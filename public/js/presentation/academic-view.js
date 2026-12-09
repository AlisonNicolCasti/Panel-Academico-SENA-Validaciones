import {
  COLUMNS_BY_RESOURCE,
  FIELD_LABELS,
  getFieldDefinitions,
  getRawRecordById,
  getRowsForResource,
  RESOURCE_LABELS,
  RESOURCES,
} from "../domain/academic.js";

export const dom = {
  tabsContainer: document.getElementById("tabsContainer"),
  topMenu: document.querySelector(".top-menu"),
  menuToggle: document.getElementById("menuToggle"),
  menuLabel: document.getElementById("menuLabel"),
  tableHead: document.getElementById("tableHead"),
  tableBody: document.getElementById("tableBody"),
  recordList: document.getElementById("recordList"),
  countLabel: document.getElementById("countLabel"),
  searchInput: document.getElementById("searchInput"),
  addBtn: document.getElementById("addBtn"),
  feedbackBox: document.getElementById("feedbackBox"),
  editorModal: document.getElementById("editorModal"),
  modalTitle: document.getElementById("modalTitle"),
  formFields: document.getElementById("formFields"),
  editorForm: document.getElementById("editorForm"),
  editorCaptcha: document.getElementById("editorCaptcha"),
  errorDialog: document.getElementById("errorDialog"),
  errorMessage: document.getElementById("errorMessage"),
  deleteDialog: document.getElementById("deleteDialog"),
  deleteDescription: document.getElementById("deleteDescription"),
  deleteCaptcha: document.getElementById("deleteCaptcha"),
  confirmDeleteBtn: document.getElementById("confirmDeleteBtn"),
  cancelDeleteBtn: document.getElementById("cancelDeleteBtn"),
  closeModalBtn: document.getElementById("closeModalBtn"),
  cancelModalBtn: document.getElementById("cancelModalBtn"),
};

const escapeHtml = (value) => String(value ?? "—").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
})[character]);

function fieldLabel(column, resource) {
  if (column === "id" && resource === "matriculas") return "ID de matrícula";
  return FIELD_LABELS[column] || column.charAt(0).toUpperCase() + column.slice(1);
}

function recordTitle(resource, row) {
  const name = [row.nombres, row.apellidos].filter(Boolean).join(" ");
  if (resource === "aprendices" || resource === "instructores") return name || `Registro #${row.id}`;
  if (resource === "matriculas" || resource === "calificaciones") return `${row.aprendizNombre} · ${row.cursoNombre}`;
  return row.nombre && row.nombre !== "—" ? row.nombre : `Registro #${row.id}`;
}

function attachmentLink(row) {
  const href = "/matriculas/" + encodeURIComponent(row.id) + "/archivo";
  return `<a class="download-button small" href="${escapeHtml(href)}" aria-label="Descargar documento de matrícula" title="${escapeHtml(row.archivo.name)}" download>Descargar</a>`;
}

function enrollmentButton(row) {
  const label = row.yaMatriculado ? "Ya matriculado" : "Matricular";
  return `<button type="button" class="small" data-enroll-id="${escapeHtml(row.id)}"${row.yaMatriculado ? " disabled" : ""}>${label}</button>`;
}

function formatCell(resource, column, row, inTable = false) {
  if (inTable && column === "id" && ["aprendices", "matriculas", "calificaciones"].includes(resource)) {
    const id = escapeHtml(row.id);
    return `<span class="table-record-id" title="${id}">${id}</span>`;
  }
  if (resource === "matriculas" && column === "aprendizNombre") {
    return `${escapeHtml(row.aprendizNombre)} <small class="learner-reference">(ID ${escapeHtml(row.aprendizId)})</small>`;
  }
  if (column === "archivosMatricula") {
    if (!row.archivosMatricula.length) return "—";
    return `<ul class="attachment-list">${row.archivosMatricula.map((item) => (
      `<li>${attachmentLink(item)} · ${escapeHtml(item.cursoNombre)}</li>`
    )).join("")}</ul>`;
  }
  if (column === "acciones") {
    const id = escapeHtml(row.id);
    const enroll = resource === "aprendices" && !inTable ? enrollmentButton(row) : "";
    const download = resource === "matriculas" && row.archivo ? attachmentLink(row) : "";
    return `<div class="action-buttons"><button type="button" class="small primary" data-edit-id="${id}">Editar</button>${enroll}${download}<button type="button" class="small danger" data-delete-id="${id}">Eliminar</button></div>`;
  }
  if (resource === "programas" && column === "estado") {
    return row.estado ? '<span class="badge badge-ok">Activo</span>' : '<span class="badge badge-warn">Inactivo</span>';
  }
  if (resource === "calificaciones" && column === "estadoNota") {
    return row.aprobado ? '<span class="badge badge-ok">Aprobado</span>' : '<span class="badge badge-danger">Refuerzo</span>';
  }
  const value = row[column];
  if (column === "estado" && typeof value === "string") {
    const tone = /^(inactivo|retirado|cancelado)$/i.test(value) ? "badge-warn" : "badge-ok";
    const badge = `<span class="badge ${tone}">${escapeHtml(value)}</span>`;
    return resource === "aprendices" && inTable
      ? `<div class="learner-status">${badge}${enrollmentButton(row)}</div>`
      : badge;
  }
  return typeof value === "boolean" ? (value ? "Activo" : "Inactivo") : escapeHtml(value);
}

function renderRecords(resource, rows, columns) {
  const fields = columns.filter((column) => column !== "acciones");
  if (resource === "aprendices") fields.push("fechaNacimiento");
  if (resource === "cursos") fields.push("descripcion");

  dom.recordList.innerHTML = rows.length ? rows.map((row) => {
    const title = recordTitle(resource, row);
    const initial = [...title.replace(/[^\p{L}\p{N}]/gu, "")][0] || "#";
    return `
      <details class="record">
        <summary><span class="record-avatar" aria-hidden="true">${escapeHtml(initial)}</span><span class="record-title">${escapeHtml(title)}</span></summary>
        <dl class="record-fields">${fields.map((column) => `<div class="record-field"><dt>${fieldLabel(column, resource)}</dt><dd>${formatCell(resource, column, row)}</dd></div>`).join("")}</dl>
        <div class="record-actions">${formatCell(resource, "acciones", row)}</div>
      </details>`;
  }).join("") : '<p class="empty">No hay registros.</p>';
}

export function setFeedback(message = "", type = "") {
  dom.feedbackBox.className = type ? `feedback ${type}` : "feedback";
  if (type === "err") {
    setDialogError(dom.feedbackBox, message);
  } else {
    dom.feedbackBox.textContent = message;
    dom.feedbackBox.hidden = !message;
  }
}

export function renderTabs(state) {
  dom.menuLabel.textContent = `Menú · ${RESOURCE_LABELS[state.currentResource]}`;
  dom.tabsContainer.innerHTML = RESOURCES.map((resource) => {
    const active = state.currentResource === resource;
    return `<button type="button" class="tab-btn${active ? " active" : ""}" data-tab="${resource}" aria-pressed="${active}">${RESOURCE_LABELS[resource]} <span class="tab-count">${getRowsForResource(state, resource).length}</span></button>`;
  }).join("");
}

export function renderCurrentView(state) {
  const resource = state.currentResource;
  const rows = getRowsForResource(state, resource);
  const query = state.search.trim().toLowerCase();
  const filtered = query ? rows.filter((row) => JSON.stringify(row).toLowerCase().includes(query)) : rows;
  const columns = (COLUMNS_BY_RESOURCE[resource] || []).filter((column) =>
    column !== "archivosMatricula" || rows.some((row) => row.archivosMatricula.length)
  );

  dom.countLabel.textContent = `${filtered.length} de ${rows.length} registro(s)`;
  dom.tableHead.closest("table").dataset.resource = resource;
  dom.tableHead.innerHTML = `<tr>${columns.map((column) => `<th scope="col" data-column="${column}">${fieldLabel(column, resource)}</th>`).join("")}</tr>`;
  renderRecords(resource, filtered, columns);

  if (!filtered.length) {
    dom.tableBody.innerHTML = `<tr><td class="empty" colspan="${columns.length}">No hay registros en "${RESOURCE_LABELS[resource]}".</td></tr>`;
    return;
  }

  dom.tableBody.innerHTML = filtered
    .map((row) => `<tr>${columns.map((column) => `<td data-column="${column}">${formatCell(resource, column, row, true)}</td>`).join("")}</tr>`)
    .join("");
}

export function openModal(state, mode, recordId = null, defaults = {}) {
  const resource = state.currentResource;
  state.modalMode = mode;
  state.editingId = recordId;
  const existing = mode === "edit" ? getRawRecordById(state, resource, recordId) || {} : defaults;
  dom.modalTitle.textContent = mode === "edit"
    ? `Editar ${RESOURCE_LABELS[resource]} (ID: ${recordId})`
    : `Agregar en ${RESOURCE_LABELS[resource]}`;

  dom.formFields.innerHTML = getFieldDefinitions(resource, state, existing).map((field) => {
    const hint = field.hint ? `<small id="hint_${field.name}" class="field-hint">${escapeHtml(field.hint)}</small>` : "";
    const describedBy = `error_${field.name}${field.hint ? " hint_" + field.name : ""}`;
    const common = `id="f_${field.name}" name="${field.name}" aria-describedby="${describedBy}"`;
    const error = `<small id="error_${field.name}" class="field-error" aria-live="polite" hidden></small>`;
    const label = `<label for="f_${field.name}">${field.label}</label>`;
    if (field.type === "select") {
      const options = field.options.map((option) => (
        `<option value="${escapeHtml(option.value)}"${String(option.value) === String(field.value) ? " selected" : ""}${option.disabled ? " disabled" : ""}>${escapeHtml(option.label)}</option>`
      )).join("");
      return `<div class="field">${label}<select ${common}${field.required === false ? "" : " required"}>${options}</select>${hint}${error}</div>`;
    }

    const attributes = [
      field.required ? "required" : "",
      field.inputMode ? `inputmode="${escapeHtml(field.inputMode)}"` : "",
      field.pattern ? `pattern="${escapeHtml(field.pattern)}"` : "",
      field.min ? `min="${escapeHtml(field.min)}"` : "",
      field.max ? `max="${escapeHtml(field.max)}"` : "",
    ].filter(Boolean).join(" ");
    return `<div class="field">${label}<input ${common} type="${field.type}" value="${escapeHtml(field.value)}" ${attributes} />${hint}${error}</div>`;
  }).join("");

  dom.editorModal.classList.add("open");
  const firstField = dom.formFields.querySelector("input, select");
  if (firstField) firstField.focus();
}

export function setFieldError(control, message = "") {
  const error = document.getElementById("error_" + control.name);
  if (!error) return;
  error.textContent = message;
  error.hidden = !message;
  if (message) control.setAttribute("aria-invalid", "true");
  else control.removeAttribute("aria-invalid");
}

function setDialogError(element, messages = []) {
  const errors = (Array.isArray(messages) ? messages : [messages]).filter(Boolean);
  element.hidden = errors.length === 0;
  if (element.hidden) {
    element.replaceChildren();
    return;
  }

  const title = document.createElement("strong");
  title.className = "error-box-title";
  title.textContent = "Error";
  if (errors.length === 1) {
    const description = document.createElement("p");
    description.textContent = errors[0];
    element.replaceChildren(title, description);
    return;
  }

  const list = document.createElement("ul");
  for (const error of errors) {
    const item = document.createElement("li");
    item.textContent = error;
    list.append(item);
  }
  element.replaceChildren(title, list);
}

export function showError(messages) {
  setDialogError(dom.errorMessage, messages);
  if (!dom.errorMessage.hidden && !dom.errorDialog.open) dom.errorDialog.showModal();
}

export function closeModal(state) {
  dom.editorModal.classList.remove("open");
  dom.editorForm.reset();
  state.editingId = null;
  dom.addBtn.focus();
}
