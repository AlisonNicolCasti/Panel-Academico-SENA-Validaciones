import { RESOURCES } from "../domain/academic.js";

const API_URL = location.origin;

async function requestJson(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(data?.message || ("Error HTTP " + response.status + "."));
    error.fields = data?.fields;
    throw error;
  }
  return data;
}

export function fetchSecurity(baseUrl = API_URL) {
  return requestJson(baseUrl + "/seguridad");
}

export async function fetchAllData(baseUrl = API_URL) {
  const entries = await Promise.all(RESOURCES.map(async (resource) => {
    const data = await requestJson(baseUrl + "/" + resource);
    if (!Array.isArray(data)) throw new Error("Respuesta inválida para " + resource);
    return [resource, data];
  }));
  return Object.fromEntries(entries);
}

async function sendMutation(path, method, payload, captchaToken, baseUrl) {
  const { csrfToken } = await fetchSecurity(baseUrl);
  const headers = { "X-CSRF-Token": csrfToken };
  if (captchaToken) headers["X-Captcha-Token"] = captchaToken;
  let body = payload;
  if (payload && !(payload instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(payload);
  }
  return requestJson(baseUrl + path, { method, headers, body });
}

export function createRecord(resource, payload, captchaToken, baseUrl = API_URL) {
  return sendMutation("/" + resource, "POST", payload, captchaToken, baseUrl);
}

export function updateRecord(resource, id, payload, captchaToken, baseUrl = API_URL) {
  return sendMutation("/" + resource + "/" + encodeURIComponent(id), "PATCH", payload, captchaToken, baseUrl);
}

export function deleteRecord(resource, id, captchaToken, baseUrl = API_URL) {
  return sendMutation("/" + resource + "/" + encodeURIComponent(id), "DELETE", undefined, captchaToken, baseUrl);
}
