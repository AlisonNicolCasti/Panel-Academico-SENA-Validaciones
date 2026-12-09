import { buildRelationalViews, getFieldDefinitions, keepsEnrollmentDate } from "./public/js/domain/academic.js";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

export class RequestError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function validateRecord(resource, input, existing, db) {
  let fieldRecord = existing;
  if (resource === "calificaciones" && Object.hasOwn(input, "matriculaId")) {
    const value = input.matriculaId;
    const matriculaId = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
    fieldRecord = { ...existing, matriculaId };
  }
  const fields = getFieldDefinitions(resource, { raw: db, views: buildRelationalViews(db) }, fieldRecord);
  const errors = {};
  const record = {};
  for (const field of fields) {
    const value = Object.hasOwn(input, field.name) ? input[field.name] : existing[field.name];
    const raw = ["string", "number", "boolean"].includes(typeof value) ? String(value) : "";
    const text = raw.normalize("NFC").trim();
    let error;
    if (!text) {
      if (field.required ?? (field.type === "select")) {
        error = field.type === "select" ? "Selecciona una opción de la lista." : "Completa este campo.";
      }
    } else if (/[\u0000-\u001F\u007F-\u009F]/u.test(raw)) {
      error = "Elimina los caracteres de control del texto.";
    } else if (field.type === "select" && !field.options.some((option) => String(option.value) === text)) {
      error = "Selecciona una opción válida de la lista.";
    } else if (field.pattern && !new RegExp("^(?:" + field.pattern + ")$", "v").test(field.inputMode === "numeric" ? raw : text)) {
      error = field.hint;
    } else if (field.type === "email" && !/^[A-Za-z0-9.!#$%&'*+/=?^_{}|~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(text)) {
      error = field.hint;
    } else if (field.type === "date") {
      if (!validDate(text)) error = "Ingresa una fecha válida.";
      else if (field.min && text < field.min) {
        if (field.name !== "fechaMatricula" || !keepsEnrollmentDate(existing, input)) error = field.hint;
      } else if (field.max && text > field.max) {
        error = field.hint;
      }
    }
    if (error) errors[field.name] = error;
    if (text || field.required !== false) record[field.name] = text;
  }
  if (resource === "matriculas" && existing.id != null && !errors.fechaMatricula
    && record.fechaMatricula !== existing.fechaMatricula) {
    const firstGradeDate = (db.calificaciones || [])
      .filter((grade) => String(grade.matriculaId) === String(existing.id))
      .map((grade) => grade.fecha)
      .sort()[0];
    if (firstGradeDate && record.fechaMatricula > firstGradeDate) {
      errors.fechaMatricula = "Esta matrícula tiene una calificación del "
        + firstGradeDate.split("-").reverse().join("/") + ". La matrícula debe ser de esa fecha o anterior.";
    }
  }
  if (Object.keys(errors).length) throw new RequestError(422, "Corrige los campos indicados.", errors);

  for (const name of ["duracion", "horas", "nota"]) {
    if (Object.hasOwn(record, name)) record[name] = Number(record[name].replace(",", "."));
  }
  if (resource === "programas" || resource === "instructores") record.estado = record.estado === "true";
  return record;
}

function validDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text.startsWith("0000")) return false;
  const date = new Date(text + "T00:00:00Z");
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === text;
}

const FILE_FORMATS = {
  pdf: { mime: "application/pdf", check: (bytes) =>
    /^%PDF-\d\.\d(?:\r\n|\r|\n)/.test(bytes.subarray(0, 12).toString("latin1"))
    && /%%EOF\s*$/.test(bytes.subarray(-1024).toString("latin1")) },
  png: { mime: "image/png", check: (bytes) =>
    bytes.subarray(0, 16).equals(Buffer.from("89504e470d0a1a0a0000000d49484452", "hex"))
    && bytes.subarray(-12).equals(Buffer.from("0000000049454e44ae426082", "hex")) },
  jpg: { mime: "image/jpeg", check: (bytes) =>
    bytes.length >= 10 && bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))
    && bytes.subarray(-2).equals(Buffer.from("ffd9", "hex")) },
};

export async function validateAttachment(file, field) {
  if (file.size > MAX_FILE_BYTES) {
    throw new RequestError(413, "El archivo supera el límite.", { [field]: "Elige un archivo de hasta 5 MB." });
  }
  const extension = file.name.split(".").at(-1).toLowerCase();
  const format = Object.hasOwn(FILE_FORMATS, extension === "jpeg" ? "jpg" : extension)
    ? FILE_FORMATS[extension === "jpeg" ? "jpg" : extension] : null;
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!file.name.includes(".") || !format || format.mime !== file.type || !format.check(bytes)) {
    throw new RequestError(422, "El archivo no tiene un formato permitido.", {
      [field]: "Selecciona un PDF, PNG o JPEG cuya extensión coincida con su contenido.",
    });
  }
  const name = file.name.split(/[\\/]/).at(-1).normalize("NFC").replace(/[\u0000-\u001F\u007F-\u009F]/gu, "");
  return { bytes, name, mime: format.mime, size: bytes.length };
}
