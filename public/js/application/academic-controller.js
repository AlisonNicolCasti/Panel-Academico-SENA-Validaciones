import { createRecord, deleteRecord, fetchAllData, fetchSecurity, updateRecord } from "../infrastructure/academic-api.js";
import { mountCaptcha } from "../infrastructure/captcha.js";
import { buildRelationalViews, getRawRecordById, gradeDateRules, keepsEnrollmentDate, normalizePayload, RESOURCE_LABELS } from "../domain/academic.js";
import {
  closeModal,
  dom,
  openModal,
  renderCurrentView,
  renderTabs,
  showError,
  setFeedback,
  setFieldError,
} from "../presentation/academic-view.js";

const state = {
  currentResource: "programas",
  raw: {},
  views: {},
  search: "",
  modalMode: "create",
  editingId: null,
  captchaSiteKey: null,
  editorChallenge: null,
  deleteTarget: null,
  saving: false,
  deleting: false,
};

function refreshView() {
  renderTabs(state);
  renderCurrentView(state);
}

async function syncData() {
  try {
    state.raw = await fetchAllData();
    dom.addBtn.disabled = false;
  } catch {
    state.raw = {};
    dom.addBtn.disabled = true;
    setFeedback("No se pudo conectar con el servidor del panel. Inícialo y recarga la página.", "err");
  }
  state.views = buildRelationalViews(state.raw);
  refreshView();
}

function selectResource(resource) {
  state.currentResource = resource;
  dom.topMenu.classList.remove("menu-open");
  dom.menuToggle.setAttribute("aria-expanded", "false");
  state.search = "";
  dom.searchInput.value = "";
  setFeedback();
  refreshView();
}

function makeChallenge(slot, action) {
  if (!state.captchaSiteKey) return null;
  const container = document.createElement("div");
  slot.append(container);
  const challenge = { container, action, loading: null, widget: null };
  void prepareChallenge(challenge);
  return challenge;
}

function prepareChallenge(challenge) {
  if (challenge.widget) return Promise.resolve(challenge.widget);
  challenge.loading ||= mountCaptcha(challenge.container, state.captchaSiteKey, challenge.action)
    .then((widget) => {
      challenge.widget = widget;
      return widget;
    })
    .catch((error) => {
      if (challenge.container.isConnected) showError(error.message);
      return null;
    })
    .finally(() => { challenge.loading = null; });
  return challenge.loading;
}

async function captchaToken(challenge) {
  if (!challenge) return undefined;
  const widget = await prepareChallenge(challenge);
  const token = widget?.response();
  if (widget && !token) showError("Completa la verificación CAPTCHA e intenta de nuevo.");
  return token || null;
}

function removeChallenge(challenge) {
  challenge?.widget?.remove();
  challenge?.container.remove();
}

function showEditor(mode, id, defaults) {
  openModal(state, mode, id, defaults);
  state.editorChallenge = makeChallenge(dom.editorCaptcha, "guardar");
}

function hideEditor() {
  if (state.saving) return;
  removeChallenge(state.editorChallenge);
  state.editorChallenge = null;
  closeModal(state);
}

function showDelete(resource, id) {
  dom.deleteDescription.textContent = "¿Eliminar el registro " + id + " de " + RESOURCE_LABELS[resource] + "? Esta acción no se puede deshacer.";
  state.deleteTarget = { resource, id, challenge: makeChallenge(dom.deleteCaptcha, "eliminar") };
  dom.deleteDialog.showModal();
  dom.cancelDeleteBtn.focus();
}

function setDeleting(value) {
  state.deleting = value;
  dom.confirmDeleteBtn.disabled = value;
  dom.cancelDeleteBtn.disabled = value;
}

async function handleDelete() {
  if (state.deleting || !state.deleteTarget) return;
  const { resource, id, challenge } = state.deleteTarget;
  setDeleting(true);
  try {
    const token = await captchaToken(challenge);
    if (token === null) return;
    await deleteRecord(resource, id, token);
    dom.deleteDialog.close();
    await syncData();
    setFeedback("Registro eliminado de " + RESOURCE_LABELS[resource] + ".", "ok");
  } catch (error) {
    challenge?.widget?.reset();
    showError(error.fields?.captcha || error.message);
  } finally {
    setDeleting(false);
  }
}

function handleRecordAction(event) {
  const enrollment = event.target.closest("[data-enroll-id]");
  if (enrollment) {
    if (enrollment.disabled) return;
    selectResource("matriculas");
    showEditor("create", null, { aprendizId: enrollment.dataset.enrollId });
    return;
  }
  const editButton = event.target.closest("[data-edit-id]");
  if (editButton) showEditor("edit", editButton.dataset.editId);
  const deleteButton = event.target.closest("[data-delete-id]");
  if (deleteButton) showDelete(state.currentResource, deleteButton.dataset.deleteId);
}

function fieldMessage(control) {
  if (control.validity.badInput) return "Ingresa un valor válido.";
  if (control.validity.valueMissing) {
    return control.tagName === "SELECT" ? "Selecciona una opción de la lista." : "Completa este campo.";
  }
  if (control.name === "fechaMatricula" && control.validity.rangeUnderflow && state.modalMode === "edit") {
    const record = getRawRecordById(state, "matriculas", state.editingId);
    const input = Object.fromEntries(new FormData(dom.editorForm));
    if (keepsEnrollmentDate(record, input)) return "";
  }
  if (control.validity.patternMismatch || control.validity.typeMismatch
    || control.validity.rangeUnderflow || control.validity.rangeOverflow) {
    return document.getElementById("hint_" + control.name)?.textContent || "Revisa el formato.";
  }
  if (control.type === "text" && control.required && !control.value.trim()) return "Completa este campo.";
  return control.validity.valid ? "" : "Revisa el valor de este campo.";
}

function editorFieldErrors() {
  return Array.from(dom.formFields.querySelectorAll('[aria-invalid="true"]'), (control) => {
    const label = control.labels[0]?.textContent || control.name;
    const message = document.getElementById("error_" + control.name).textContent;
    return label + ". " + message;
  });
}

function showSaveErrors(error) {
  for (const [name, message] of Object.entries(error.fields || {})) {
    const control = dom.editorForm.elements.namedItem(name);
    if (control) setFieldError(control, message);
  }
  const messages = editorFieldErrors();
  if (error.fields?.captcha) messages.push(error.fields.captcha);
  showError(messages.length ? messages : error.message);
}

function setSaving(value) {
  state.saving = value;
  dom.editorForm.querySelector('[type="submit"]').disabled = value;
  dom.closeModalBtn.disabled = value;
  dom.cancelModalBtn.disabled = value;
}

async function handleFormSubmit(event) {
  event.preventDefault();
  if (state.saving) return;
  for (const control of dom.formFields.querySelectorAll("input, select")) {
    setFieldError(control, fieldMessage(control));
  }
  const errors = editorFieldErrors();
  if (errors.length) {
    showError(errors);
    return;
  }

  const resource = state.currentResource;
  const id = state.modalMode === "edit" ? state.editingId : null;
  const payload = normalizePayload(resource, new FormData(dom.editorForm));

  setSaving(true);
  try {
    const token = await captchaToken(state.editorChallenge);
    if (token === null) return;
    if (id !== null) await updateRecord(resource, id, payload, token);
    else await createRecord(resource, payload, token);
    setSaving(false);
    hideEditor();
    await syncData();
    setFeedback((id === null ? "Nuevo registro creado en " : "Registro actualizado en ") + RESOURCE_LABELS[resource] + ".", "ok");
  } catch (error) {
    state.editorChallenge?.widget?.reset();
    showSaveErrors(error);
  } finally {
    setSaving(false);
  }
}

async function startAcademicPanel() {
  dom.addBtn.disabled = true;
  dom.tabsContainer.addEventListener("click", (event) => {
    const button = event.target.closest("[data-tab]");
    if (button) selectResource(button.dataset.tab);
  });
  dom.tableBody.addEventListener("click", handleRecordAction);
  dom.recordList.addEventListener("click", handleRecordAction);
  dom.editorForm.addEventListener("submit", handleFormSubmit);
  dom.formFields.addEventListener("input", (event) => {
    if (event.target.hasAttribute("aria-invalid")) {
      setFieldError(event.target, fieldMessage(event.target));
    }
  });
  dom.formFields.addEventListener("change", ({ target }) => {
    if (state.currentResource !== "calificaciones" || target.name !== "matriculaId") return;
    const control = dom.editorForm.elements.namedItem("fecha");
    const { min, max, hint } = gradeDateRules(state.raw.matriculas || [], target.value);
    control.max = max;
    if (min) control.min = min;
    else control.removeAttribute("min");
    document.getElementById("hint_fecha").textContent = hint;
    setFieldError(control, fieldMessage(control));
  });
  dom.addBtn.addEventListener("click", () => showEditor("create"));
  dom.closeModalBtn.addEventListener("click", hideEditor);
  dom.cancelModalBtn.addEventListener("click", hideEditor);
  dom.editorModal.addEventListener("click", (event) => {
    if (event.target === dom.editorModal) hideEditor();
  });
  dom.confirmDeleteBtn.addEventListener("click", handleDelete);
  dom.cancelDeleteBtn.addEventListener("click", () => dom.deleteDialog.close());
  dom.deleteDialog.addEventListener("cancel", (event) => {
    if (state.deleting) event.preventDefault();
  });
  dom.deleteDialog.addEventListener("close", () => {
    removeChallenge(state.deleteTarget?.challenge);
    state.deleteTarget = null;
  });
  dom.menuToggle.addEventListener("click", () => {
    const isOpen = dom.topMenu.classList.toggle("menu-open");
    dom.menuToggle.setAttribute("aria-expanded", String(isOpen));
  });
  dom.searchInput.addEventListener("input", (event) => {
    state.search = event.target.value;
    renderCurrentView(state);
  });
  dom.errorDialog.addEventListener("close", () => {
    if (dom.editorModal.classList.contains("open")) {
      dom.formFields.querySelector('[aria-invalid="true"]')?.focus();
    }
  });
  document.addEventListener("keydown", (event) => {
    if (dom.errorDialog.open) return;
    if (event.key === "Escape" && dom.editorModal.classList.contains("open")) hideEditor();
    if (event.key === "Escape" && dom.topMenu.classList.contains("menu-open")) {
      dom.topMenu.classList.remove("menu-open");
      dom.menuToggle.setAttribute("aria-expanded", "false");
      dom.menuToggle.focus();
    }
  });

  try {
    const security = await fetchSecurity();
    state.captchaSiteKey = security.captchaSiteKey;
    await syncData();
  } catch {
    setFeedback("No se pudo iniciar la verificación de seguridad. Recarga la página.", "err");
  }
}

void startAcademicPanel();
