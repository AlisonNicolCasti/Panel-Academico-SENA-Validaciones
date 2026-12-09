import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { basename, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { DELETE_DEPENDENCIES, RESOURCES, RESOURCE_LABELS } from "./public/js/domain/academic.js";
import { MAX_FILE_BYTES, RequestError, validateAttachment, validateRecord } from "./validation.js";

const port = Number(process.env.PORT || 3000);
const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = resolve(root, "public");
const defaultDatabase = resolve(root, "message.json");
const databasePath = resolve(process.env.PANEL_DATA_FILE || defaultDatabase);
const uploadDir = resolve(process.env.PANEL_UPLOAD_DIR || resolve(root, "uploads"));
const enrollmentFileFields = ["archivo", "carnet"];
const allowedHosts = new Set(["localhost:" + port, "127.0.0.1:" + port]);
const siteKey = process.env.TURNSTILE_SITE_KEY;
const secretKey = process.env.TURNSTILE_SECRET_KEY;
if (Boolean(siteKey) !== Boolean(secretKey)) throw new Error("Configura las dos claves de Turnstile juntas.");

const csrfSecret = randomBytes(32);
const csrfCookie = "panel_csrf";
const rateLimits = new Map();
const captchaUses = new Map();
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const csp = [
  "default-src 'self'",
  "script-src 'self'" + (siteKey ? " https://challenges.cloudflare.com" : ""),
  "frame-src " + (siteKey ? "https://challenges.cloudflare.com" : "'none'"),
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");
function loadDatabase() {
  try {
    return JSON.parse(readFileSync(databasePath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT" || process.env.PANEL_DATA_FILE) throw error;
    return JSON.parse(readFileSync(resolve(root, "message.example.json"), "utf8"));
  }
}

let db = loadDatabase();
let activeUploads = 0;

function reply(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}

function session(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)panel_csrf=([a-f0-9]{64})(?=;|$)/)?.[1];
}

function csrfToken(value) {
  return createHmac("sha256", csrfSecret).update(value).digest("hex");
}

function checkCsrf(req, origin) {
  const token = req.headers["x-csrf-token"];
  const id = session(req);
  if ((req.headers.origin && req.headers.origin !== origin) || !id || typeof token !== "string"
    || !/^[a-f0-9]{64}$/.test(token)
    || !timingSafeEqual(Buffer.from(token), Buffer.from(csrfToken(id)))) {
    throw new RequestError(403, "La verificación de seguridad venció. Intenta guardar de nuevo.");
  }
}

function limitRequests(req, res, write) {
  const now = Date.now();
  const key = req.socket.remoteAddress;
  let limits = rateLimits.get(key);
  if (!limits || limits.expires <= now) {
    limits = { reads: 0, writes: 0, expires: now + 60_000 };
    rateLimits.set(key, limits);
  }
  if (++limits[write ? "writes" : "reads"] > (write ? 20 : 120)) {
    const seconds = Math.ceil((limits.expires - now) / 1000);
    res.setHeader("Retry-After", seconds);
    throw new RequestError(429, "Demasiadas peticiones. Vuelve a intentarlo en " + seconds + " segundos.");
  }
}

setInterval(() => {
  const now = Date.now();
  for (const [key, limits] of rateLimits) if (limits.expires <= now) rateLimits.delete(key);
  for (const [key, expires] of captchaUses) if (expires <= now) captchaUses.delete(key);
}, 60_000).unref();

async function verifyCaptcha(req, hostname, action) {
  if (!secretKey) return;
  const token = req.headers["x-captcha-token"];
  const error = new RequestError(422, "Completa la verificación CAPTCHA.", { captcha: "Completa una nueva verificación." });
  if (typeof token !== "string" || !token.length || token.length > 2048) throw error;

  const hash = createHash("sha256").update(token).digest("hex");
  if ((captchaUses.get(hash) || 0) > Date.now()) throw error;
  captchaUses.set(hash, Date.now() + 300_000);

  let result;
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: secretKey, response: token }),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error("Siteverify");
    result = await response.json();
  } catch {
    throw new RequestError(503, "El servicio CAPTCHA no responde. Intenta de nuevo.", {
      captcha: "Vuelve a intentar la verificación.",
    });
  }
  if (result.success !== true || result.hostname !== hostname || result.action !== action) throw error;
}

function readBody(req, maxBytes, tooLarge) {
  if (Number(req.headers["content-length"]) > maxBytes) throw tooLarge;
  return new Promise((resolveBody, rejectBody) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.pause();
        chunks.length = 0;
        rejectBody(tooLarge);
      } else {
        chunks.push(chunk);
      }
    });
    req.once("end", () => resolveBody(Buffer.concat(chunks)));
    req.once("error", rejectBody);
  });
}

async function parseSave(req, resource) {
  const contentType = req.headers["content-type"] || "";
  const multipart = /^multipart\/form-data(?:;|$)/i.test(contentType);
  if (multipart && resource !== "matriculas") throw new RequestError(415, "Los archivos se adjuntan en Matrículas.");
  if (!multipart && !/^application\/json(?:;|$)/i.test(contentType)) {
    throw new RequestError(415, "Formato de formulario inválido.");
  }
  if (multipart && activeUploads >= 4) throw new RequestError(429, "Hay varias cargas en curso. Intenta de nuevo.");
  if (multipart) activeUploads++;
  try {
    const maxFiles = req.method === "PATCH" ? enrollmentFileFields.length : 1;
    const sizeError = multipart
      ? new RequestError(413, "La carga supera el límite. Cada archivo puede pesar hasta 5 MB.")
      : new RequestError(413, "El formulario es demasiado grande. Reduce la cantidad de texto.");
    const bytes = await readBody(req, multipart ? maxFiles * MAX_FILE_BYTES + 64 * 1024 : 32 * 1024, sizeError);
    if (!multipart) {
      let input;
      try { input = JSON.parse(bytes.toString("utf8")); } catch {
        throw new RequestError(400, "El formulario contiene datos inválidos.");
      }
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new RequestError(400, "Formulario inválido.");
      return { input };
    }
    let form;
    try { form = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData(); } catch {
      throw new RequestError(400, "No se pudo leer la carga. Selecciona los archivos de nuevo.");
    }
    const attachments = {};
    const input = Object.fromEntries(form);
    for (const [name, value] of form) {
      if (!enrollmentFileFields.includes(name)) {
        if (typeof value !== "string") throw new RequestError(422, "Usa los campos de archivo de la matrícula.");
        continue;
      }
      if (typeof value === "string" || form.getAll(name).length !== 1) {
        throw new RequestError(422, "Corrige el archivo indicado.", { [name]: "Selecciona un solo archivo en este campo." });
      }
      if (name === "carnet" && req.method !== "PATCH") {
        throw new RequestError(422, "Agrega el carné al editar la matrícula.");
      }
      attachments[name] = await validateAttachment(value, name);
      delete input[name];
    }
    return { input, attachments };
  } finally {
    if (multipart) activeUploads--;
  }
}

function saveDatabase(resource, rows) {
  const next = { ...db, [resource]: rows };
  const tmp = databasePath + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { flag: "wx" });
    renameSync(tmp, databasePath);
    db = next;
  } finally {
    rmSync(tmp, { force: true });
  }
}

function filePath(id) {
  return typeof id === "string" && /^[a-f0-9-]{36}$/.test(id) ? resolve(uploadDir, id) : null;
}

function removeFile(file) {
  const path = filePath(file?.id);
  if (path) {
    try { rmSync(path, { force: true }); } catch (error) { console.error(error.message); }
  }
}

function storeRecord(resource, id, input, attachments = {}) {
  const current = id === undefined ? undefined : db[resource].find((row) => String(row.id) === id);
  if (id !== undefined && !current) throw new RequestError(404, "Ya no existe este registro.");
  const record = { ...current, ...validateRecord(resource, input, current || {}, db), id: current?.id ?? randomUUID() };
  const learnerChanged = resource === "matriculas" && (!current || String(current.aprendizId) !== record.aprendizId);
  if (learnerChanged && db.matriculas.some((enrollment) => String(enrollment.aprendizId) === record.aprendizId)) {
    throw new RequestError(409, "El aprendiz ya tiene una matrícula registrada.", {
      aprendizId: "Selecciona un aprendiz sin matrícula.",
    });
  }
  if (learnerChanged && current) {
    const errors = {};
    for (const name of enrollmentFileFields) {
      if (current[name] && !attachments[name]) errors[name] = "Adjunta el archivo del aprendiz seleccionado.";
    }
    if (Object.keys(errors).length) throw new RequestError(422, "Los archivos pertenecen al aprendiz anterior.", errors);
  }
  const replaced = [];
  try {
    if (Object.keys(attachments).length) mkdirSync(uploadDir, { recursive: true });
    for (const [name, { bytes, ...metadata }] of Object.entries(attachments)) {
      record[name] = { ...metadata, id: randomUUID() };
      replaced.push(name);
      writeFileSync(filePath(record[name].id), bytes, { flag: "wx" });
    }
    saveDatabase(resource, current ? db[resource].map((row) => row === current ? record : row) : [...db[resource], record]);
  } catch (error) {
    for (const name of replaced) removeFile(record[name]);
    throw error;
  }
  for (const name of replaced) removeFile(current?.[name]);
  return record;
}

function deleteRecord(resource, id) {
  const current = db[resource].find((row) => String(row.id) === id);
  if (!current) throw new RequestError(404, "Ya no existe este registro.");
  const dependencies = [];
  for (const [collection, field] of DELETE_DEPENDENCIES[resource] || []) {
    const count = db[collection].filter((record) => record[field] != null && String(record[field]) === id).length;
    if (count) dependencies.push(RESOURCE_LABELS[collection] + " (" + count + ")");
  }
  if (dependencies.length) {
    const action = resource === "programas"
      ? "Asigna sus aprendices o cursos a otro programa antes de eliminarlo."
      : "Revisa los registros relacionados antes de eliminarlo.";
    throw new RequestError(409, "Hay registros vinculados en " + dependencies.join(" y ") + ". " + action);
  }
  saveDatabase(resource, db[resource].filter((row) => row !== current));
  if (resource === "matriculas") {
    for (const name of enrollmentFileFields) removeFile(current[name]);
  }
}

function sendFile(path, res, method) {
  let size;
  try {
    if (!path) throw new Error();
    const stat = statSync(path);
    if (!stat.isFile()) throw new Error();
    size = stat.size;
  } catch {
    throw new RequestError(404, "Archivo no encontrado.");
  }
  res.setHeader("Content-Length", size);
  if (method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(path).on("error", () => res.destroy()).pipe(res);
}

async function handle(req, res) {
  const host = req.headers.host;
  if (!allowedHosts.has(host) || req.headers["sec-fetch-site"] === "cross-site") {
    throw new RequestError(403, "Origen no permitido.");
  }
  const origin = "http://" + host;
  const url = new URL(req.url, origin);
  if (url.origin !== origin) throw new RequestError(403, "Origen no permitido.");
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { throw new RequestError(400, "Ruta inválida."); }
  const [, resource, id, subpath, extra] = pathname.split("/");
  const read = req.method === "GET" || req.method === "HEAD";

  if (pathname === "/seguridad" && read) {
    limitRequests(req, res, false);
    const existing = session(req);
    const id = existing || randomBytes(32).toString("hex");
    if (!existing) res.setHeader("Set-Cookie", csrfCookie + "=" + id + "; Path=/; HttpOnly; SameSite=Strict");
    reply(res, 200, { csrfToken: csrfToken(id), captchaSiteKey: siteKey || null });
    return;
  }
  if (RESOURCES.includes(resource)) {
    limitRequests(req, res, !read);
    if (read && !subpath) {
      const value = id ? db[resource].find((row) => String(row.id) === id) : db[resource];
      if (!value) throw new RequestError(404, "Registro no encontrado.");
      reply(res, 200, value);
      return;
    }
    if (read && resource === "matriculas" && enrollmentFileFields.includes(subpath) && !extra) {
      const file = db.matriculas.find((row) => String(row.id) === id)?.[subpath];
      if (!file) throw new RequestError(404, "Esta matrícula no tiene un archivo adjunto.");
      const name = encodeURIComponent(basename(file.name)).replace(/['()*]/g, (char) => "%" + char.charCodeAt(0).toString(16));
      res.setHeader("Content-Disposition", "attachment; filename*=UTF-8''" + name);
      res.setHeader("Content-Type", file.mime);
      res.setHeader("Cache-Control", "no-store");
      sendFile(filePath(file.id), res, req.method);
      return;
    }
    if (!subpath && ((req.method === "POST" && !id) || (["PATCH", "DELETE"].includes(req.method) && id))) {
      checkCsrf(req, origin);
      await verifyCaptcha(req, url.hostname, req.method === "DELETE" ? "eliminar" : "guardar");
      if (req.method === "DELETE") {
        deleteRecord(resource, id);
        reply(res, 200, { ok: true });
      } else {
        const { input, attachments } = await parseSave(req, resource);
        reply(res, id ? 200 : 201, storeRecord(resource, id || undefined, input, attachments));
      }
      return;
    }
    throw new RequestError(404, "Ruta no encontrada.");
  }
  if (!read) throw new RequestError(405, "Método no permitido.");
  const path = resolve(publicDir, "." + (pathname === "/" ? "/index.html" : pathname));
  const type = types[extname(path)];
  if (!path.startsWith(publicDir + sep) || !type) throw new RequestError(404, "Ruta no encontrada.");
  res.setHeader("Content-Type", type);
  sendFile(path, res, req.method);
}

const server = createServer({ requestTimeout: 20_000, headersTimeout: 10_000 }, (req, res) => {
  res.setHeader("Content-Security-Policy", csp);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  handle(req, res).catch((error) => {
    if (res.headersSent) return res.destroy();
    res.removeHeader("Content-Disposition");
    if (!req.complete) res.setHeader("Connection", "close");
    if (!(error instanceof RequestError)) console.error(error);
    reply(res, error.status || 500, {
      message: error.status ? error.message : "No se pudo completar la operación. Intenta de nuevo.",
      fields: error.fields,
    });
  });
});
server.maxConnections = 64;
server.listen(port, "127.0.0.1", () => console.log("Panel Académico en http://localhost:" + port));
