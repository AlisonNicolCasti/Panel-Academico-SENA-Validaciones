export const RESOURCES = [
  "programas",
  "aprendices",
  "instructores",
  "cursos",
  "matriculas",
  "calificaciones",
];

export const RESOURCE_LABELS = {
  programas: "Programas",
  aprendices: "Aprendices",
  instructores: "Instructores",
  cursos: "Cursos",
  matriculas: "Matrículas",
  calificaciones: "Calificaciones",
};

export const COLUMNS_BY_RESOURCE = {
  programas: ["id", "nombre", "codigo", "nivel", "duracion", "estado", "acciones"],
  aprendices: ["id", "documento", "nombres", "apellidos", "correo", "telefono", "ciudad", "estado", "archivosMatricula", "acciones"],
  instructores: ["id", "documento", "nombres", "apellidos", "especialidad", "correo", "estado", "acciones"],
  cursos: ["id", "nombre", "horas", "instructorNombre", "especialidad", "estado", "acciones"],
  matriculas: ["id", "aprendizNombre", "cursoNombre", "ciudadAprendiz", "fechaMatricula", "estado", "acciones"],
  calificaciones: ["id", "aprendizNombre", "cursoNombre", "nota", "observacion", "estadoNota", "fecha", "acciones"],
};

export const FIELD_LABELS = {
  id: "ID",
  archivosMatricula: "Descargas de matrícula",
  codigo: "Código",
  duracion: "Duración (meses)",
  telefono: "Teléfono",
  instructorNombre: "Instructor",
  aprendizNombre: "Aprendiz",
  cursoNombre: "Curso",
  ciudadAprendiz: "Ciudad",
  fechaMatricula: "Fecha de matrícula",
  estadoNota: "Resultado",
  observacion: "Observación",
  fechaNacimiento: "Fecha de nacimiento",
  descripcion: "Descripción",
};

export const DELETE_DEPENDENCIES = {
  programas: [["aprendices", "programaId"], ["cursos", "programaId"]],
  aprendices: [["matriculas", "aprendizId"]],
  instructores: [["cursos", "instructorId"]],
  cursos: [["matriculas", "cursoId"]],
  matriculas: [["calificaciones", "matriculaId"]],
};

function nameRules(limit) {
  return {
    pattern: "[\\p{L}\\p{M}\\p{Nd} ]{1," + limit + "}",
    hint: "Usa solo letras, números y espacios. Máximo " + limit + " caracteres.",
  };
}

const PERSON_NAME_RULES = nameRules(60);
const ACADEMIC_NAME_RULES = nameRules(100);

const EMAIL_FORMAT = {
  pattern: "[^.@]+(?:[.][^.@]+)*@[^.@]+(?:[.][^.@]+)*[.][A-Za-z]{2,63}",
  hint: "Usa un formato como usuario@dominio.com.",
};

const DOCUMENT_DIGITS = {
  inputMode: "numeric",
  pattern: "[0-9]{1,10}",
  hint: "Hasta 10 dígitos.",
};

const NUMBER_FIELDS = {
  programas: ["duracion"],
  cursos: ["horas"],
  calificaciones: ["nota"],
};

const BOOLEAN_FIELDS = {
  programas: ["estado"],
  instructores: ["estado"],
};

export function normalizeProgramas(programas = []) {
  return programas.map((programa) => ({
    ...programa,
    nombre: programa.nombre ?? "—",
    codigo: programa.codigo ?? "—",
    nivel: programa.nivel ?? "—",
    duracion: programa.duracion ?? "—",
    estado: typeof programa.estado === "boolean" ? programa.estado : false,
  }));
}

/** Builds display-only records while leaving the persisted source records unchanged. */
export function buildRelationalViews(db) {
  const instructorById = new Map((db.instructores || []).map((item) => [String(item.id), item]));
  const apprenticeById = new Map((db.aprendices || []).map((item) => [String(item.id), item]));
  const courseById = new Map((db.cursos || []).map((item) => [String(item.id), item]));

  const cursos = (db.cursos || []).map((course) => {
    const instructor = instructorById.get(String(course.instructorId));
    return {
      ...course,
      instructorNombre: instructor ? `${instructor.nombres} ${instructor.apellidos}` : `Instructor #${course.instructorId}`,
      especialidad: instructor?.especialidad ?? "Sin especialidad",
    };
  });

  const matriculas = (db.matriculas || []).map((enrollment) => {
    const apprentice = apprenticeById.get(String(enrollment.aprendizId));
    const course = courseById.get(String(enrollment.cursoId));
    return {
      ...enrollment,
      aprendizNombre: apprentice ? `${apprentice.nombres} ${apprentice.apellidos}` : `Aprendiz #${enrollment.aprendizId}`,
      ciudadAprendiz: apprentice?.ciudad ?? "—",
      cursoNombre: course?.nombre ?? `Curso #${enrollment.cursoId}`,
    };
  });

  const enrolledLearnerIds = new Set();
  const attachmentsByLearner = new Map();
  for (const enrollment of matriculas) {
    const learnerId = String(enrollment.aprendizId);
    enrolledLearnerIds.add(learnerId);
    if (!enrollment.archivo) continue;
    if (!attachmentsByLearner.has(learnerId)) attachmentsByLearner.set(learnerId, []);
    attachmentsByLearner.get(learnerId).push(enrollment);
  }
  const aprendices = (db.aprendices || []).map((learner) => ({
    ...learner,
    yaMatriculado: enrolledLearnerIds.has(String(learner.id)),
    archivosMatricula: attachmentsByLearner.get(String(learner.id)) || [],
  }));

  const enrollmentById = new Map(matriculas.map((item) => [String(item.id), item]));
  const calificaciones = (db.calificaciones || []).map((grade) => {
    const enrollment = enrollmentById.get(String(grade.matriculaId));
    return {
      ...grade,
      aprendizNombre: enrollment?.aprendizNombre ?? "Desconocido",
      cursoNombre: enrollment?.cursoNombre ?? "Desconocido",
      aprobado: Number(grade.nota) >= 3.0,
    };
  });

  return {
    programas: normalizeProgramas(db.programas),
    aprendices,
    cursos,
    matriculas,
    calificaciones,
  };
}

export function getRowsForResource(state, resource) {
  return state.views[resource] || state.raw[resource] || [];
}

export function getRawRecordById(state, resource, id) {
  return (state.raw[resource] || []).find((item) => String(item.id) === String(id)) || null;
}

function booleanOptions(value, trueLabel, falseLabel) {
  return {
    type: "select",
    value: value === false ? "false" : "true",
    options: [
      { value: "true", label: trueLabel },
      { value: "false", label: falseLabel },
    ],
  };
}

const bogotaCalendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Bogota",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function bogotaDateParts(date = new Date()) {
  return Object.fromEntries(bogotaCalendar.formatToParts(date).map(({ type, value }) => [type, value]));
}

function birthDateLimits() {
  const parts = bogotaDateParts();
  const year = Number(parts.year);
  const month = Number(parts.month) - 1;
  const day = Number(parts.day);

  function yearsAgo(years) {
    const date = new Date(Date.UTC(year - years, month, day));
    if (date.getUTCMonth() !== month) date.setUTCDate(0);
    return date;
  }

  const oldest = yearsAgo(101);
  oldest.setUTCDate(oldest.getUTCDate() + 1);
  return {
    min: oldest.toISOString().slice(0, 10),
    max: yearsAgo(14).toISOString().slice(0, 10),
  };
}

function todayInBogota() {
  const { year, month, day } = bogotaDateParts();
  return [year, month, day].join("-");
}

function enrollmentDateField(existing) {
  const today = todayInBogota();
  return {
    name: "fechaMatricula",
    label: "Fecha de matrícula",
    type: "date",
    required: true,
    min: today,
    hint: "Para registrar o cambiar la matrícula, selecciona hoy o una fecha posterior.",
    value: existing.fechaMatricula ?? today,
  };
}

export function keepsEnrollmentDate(existing, input) {
  return existing?.id != null && ["fechaMatricula", "aprendizId", "cursoId"].every((field) =>
    !Object.hasOwn(input, field) || String(input[field]).trim() === String(existing[field])
  );
}

export function gradeDateRules(enrollments, enrollmentId) {
  const min = enrollments.find((item) => String(item.id) === String(enrollmentId))?.fechaMatricula;
  const max = todayInBogota();
  let hint = "Selecciona una matrícula y usa una fecha hasta hoy.";
  if (min) {
    const enrollmentDate = min.split("-").reverse().join("/");
    hint = min > max
      ? "La matrícula está programada para el " + enrollmentDate + ". Podrás calificar a partir de ese día."
      : "Usa una fecha entre la fecha de matrícula (" + enrollmentDate + ") y hoy, ambos inclusive.";
  }
  return { min, max, hint };
}

function programField(programs, existing) {
  const value = String(existing.programaId ?? "");
  const required = existing.id == null || Boolean(value);
  return {
    name: "programaId",
    label: "Programa",
    type: "select",
    required,
    value,
    options: [
      { value: "", label: required ? "Selecciona un programa" : "Sin programa asignado", disabled: required },
      ...programs.map((program) => ({ value: String(program.id), label: program.nombre })),
    ],
  };
}

export function getFieldDefinitions(resource, state, existing = {}) {
  const learners = state.views.aprendices || [];
  const assignedLearner = existing.id == null ? null : String(existing.aprendizId);
  const learnerOptions = learners.map((learner) => {
    const value = String(learner.id);
    const disabled = learner.yaMatriculado && value !== assignedLearner;
    const label = `${learner.nombres} ${learner.apellidos} (ID ${value})`;
    return { value, label: disabled ? label + " · Ya matriculado" : label, disabled };
  });
  const availableLearner = learnerOptions.find((option) => !option.disabled);
  const selectedLearner = String(existing.aprendizId ?? availableLearner?.value ?? "");
  if (!availableLearner) {
    learnerOptions.unshift({ value: "", label: "No hay aprendices disponibles", disabled: true });
  }

  const enrollments = state.views.matriculas || [];
  const gradeEnrollmentId = String(existing.matriculaId ?? enrollments[0]?.id ?? "");
  const gradeDate = gradeDateRules(enrollments, gradeEnrollmentId);

  const fields = {
    programas: [
      { name: "nombre", label: "Nombre del programa", type: "text", ...ACADEMIC_NAME_RULES, required: true, value: existing.nombre ?? "" },
      { name: "codigo", label: "Código", type: "text", required: true, value: existing.codigo ?? "" },
      { name: "nivel", label: "Nivel", type: "text", required: true, value: existing.nivel ?? "Tecnólogo" },
      { name: "duracion", label: "Duración (meses)", type: "text", inputMode: "numeric", pattern: "[0-9]{1,2}", hint: "Hasta 2 dígitos.", required: true, value: existing.duracion ?? 12 },
      { name: "estado", label: "Estado", ...booleanOptions(existing.estado, "Activo", "Inactivo") },
    ],
    aprendices: [
      { name: "documento", label: "Documento", type: "text", ...DOCUMENT_DIGITS, required: true, value: existing.documento ?? "" },
      { name: "nombres", label: "Nombres", type: "text", ...PERSON_NAME_RULES, required: true, value: existing.nombres ?? "" },
      { name: "apellidos", label: "Apellidos", type: "text", ...PERSON_NAME_RULES, required: true, value: existing.apellidos ?? "" },
      { name: "correo", label: "Correo", type: "email", ...EMAIL_FORMAT, required: true, value: existing.correo ?? "" },
      { name: "telefono", label: "Teléfono", type: "tel", inputMode: "numeric", pattern: "[0-9]{1,10}", hint: "Hasta 10 dígitos.", required: true, value: existing.telefono ?? "" },
      {
        name: "fechaNacimiento",
        label: "Fecha de nacimiento",
        type: "date",
        required: true,
        ...birthDateLimits(),
        hint: "El aprendiz debe tener entre 14 y 100 años cumplidos.",
        value: existing.fechaNacimiento ?? "2003-01-01",
      },
      { name: "ciudad", label: "Ciudad", type: "text", required: true, value: existing.ciudad ?? "Neiva" },
      programField(state.raw.programas || [], existing),
      { name: "estado", label: "Estado", type: "select", value: existing.estado ?? "Activo", options: ["Activo", "Inactivo"].map((value) => ({ value, label: value })) },
    ],
    instructores: [
      { name: "documento", label: "Documento", type: "text", ...DOCUMENT_DIGITS, required: true, value: existing.documento ?? "" },
      { name: "nombres", label: "Nombres", type: "text", ...PERSON_NAME_RULES, required: true, value: existing.nombres ?? "" },
      { name: "apellidos", label: "Apellidos", type: "text", ...PERSON_NAME_RULES, required: true, value: existing.apellidos ?? "" },
      { name: "correo", label: "Correo", type: "email", ...EMAIL_FORMAT, required: true, value: existing.correo ?? "" },
      { name: "especialidad", label: "Especialidad", type: "text", required: true, value: existing.especialidad ?? "" },
      { name: "estado", label: "Estado", ...booleanOptions(existing.estado, "Activo", "Inactivo") },
    ],
    cursos: [
      { name: "nombre", label: "Nombre del curso", type: "text", ...ACADEMIC_NAME_RULES, required: true, value: existing.nombre ?? "" },
      { name: "descripcion", label: "Descripción", type: "text", required: true, value: existing.descripcion ?? "" },
      { name: "horas", label: "Horas", type: "text", inputMode: "numeric", pattern: "[0-9]{1,3}", hint: "Hasta 3 dígitos.", required: true, value: existing.horas ?? 40 },
      programField(state.raw.programas || [], existing),
      {
        name: "instructorId",
        label: "Instructor",
        type: "select",
        value: String(existing.instructorId ?? state.raw.instructores?.[0]?.id ?? "1"),
        options: (state.raw.instructores || []).map((item) => ({ value: String(item.id), label: `${item.nombres} ${item.apellidos} (ID ${item.id})` })),
      },
      { name: "estado", label: "Estado", type: "select", value: existing.estado ?? "Disponible", options: ["Disponible", "No disponible"].map((value) => ({ value, label: value })) },
    ],
    matriculas: [
      {
        name: "aprendizId",
        label: "Aprendiz",
        type: "select",
        value: selectedLearner,
        options: learnerOptions,
      },
      {
        name: "cursoId",
        label: "Curso",
        type: "select",
        value: String(existing.cursoId ?? state.raw.cursos?.[0]?.id ?? "1"),
        options: (state.raw.cursos || []).map((item) => ({ value: String(item.id), label: `${item.nombre} (ID ${item.id})` })),
      },
      enrollmentDateField(existing),
      { name: "estado", label: "Estado", type: "select", value: existing.estado ?? "Matriculado", options: ["Matriculado", "Retirado"].map((value) => ({ value, label: value })) },
    ],
    calificaciones: [
      {
        name: "matriculaId",
        label: "Matrícula",
        type: "select",
        value: gradeEnrollmentId,
        options: enrollments.map((item) => ({ value: String(item.id), label: `#${item.id} — ${item.aprendizNombre} en ${item.cursoNombre}` })),
      },
      { name: "nota", label: "Nota (0.0 - 5.0)", type: "text", inputMode: "decimal", pattern: "[0-4]([.,][0-9])?|5([.,]0)?", hint: "Entre 0 y 5, con hasta un decimal.", required: true, value: existing.nota ?? 3.5 },
      { name: "observacion", label: "Observación", type: "text", required: true, value: existing.observacion ?? "" },
      {
        name: "fecha",
        label: "Fecha de calificación",
        type: "date",
        required: true,
        ...gradeDate,
        value: existing.fecha ?? gradeDate.max,
      },
    ],
  };

  return fields[resource] || [];
}

export function normalizePayload(resource, formData) {
  const data = Object.fromEntries(formData.entries());
  (NUMBER_FIELDS[resource] || []).forEach((field) => {
    const value = field === "nota" ? data[field]?.replace(",", ".") : data[field];
    data[field] = Number(value);
  });
  (BOOLEAN_FIELDS[resource] || []).forEach((field) => {
    data[field] = data[field] === "true";
  });
  return data;
}
