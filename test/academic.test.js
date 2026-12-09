import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildRelationalViews } from "../public/js/domain/academic.js";
import { validateRecord } from "../validation.js";

function demo() {
  return JSON.parse(readFileSync(new URL("../message.example.json", import.meta.url), "utf8"));
}

test("una matrícula se relaciona con el ID del aprendiz", () => {
  const db = demo();
  db.aprendices[1].nombres = db.aprendices[0].nombres;
  db.aprendices[1].apellidos = db.aprendices[0].apellidos;
  db.matriculas[0].aprendizId = Number(db.aprendices[0].id);
  assert.deepEqual(buildRelationalViews(db).aprendices.map((row) => row.yaMatriculado), [true, false]);
});

test("los nombres aceptan letras, espacios y números", () => {
  const db = demo();
  const current = db.aprendices[0];
  assert.equal(validateRecord("aprendices", { nombres: "María 2" }, current, db).nombres, "María 2");
  assert.throws(
    () => validateRecord("aprendices", { nombres: "María #" }, current, db),
    (error) => error.status === 422 && Boolean(error.fields.nombres),
  );
});

test("las fechas fuera del rango de edad se rechazan", () => {
  const db = demo();
  for (const fechaNacimiento of ["1800-01-01", "2999-01-01"]) {
    assert.throws(
      () => validateRecord("aprendices", { fechaNacimiento }, db.aprendices[0], db),
      (error) => error.status === 422 && Boolean(error.fields.fechaNacimiento),
    );
  }
});

test("los programas deben existir al vincular aprendices o cursos", () => {
  const db = demo();
  for (const resource of ["aprendices", "cursos"]) {
    const current = db[resource][0];
    assert.equal(validateRecord(resource, {}, current, db).programaId, "1");
    for (const programaId of ["", "no-existe"]) {
      assert.throws(() => validateRecord(resource, { programaId }, current, db),
        (error) => error.status === 422 && Boolean(error.fields.programaId));
    }
  }
});

test("la fecha de matrícula solo puede quedar en el pasado al conservar el registro original", () => {
  const db = demo();
  const existing = { ...db.matriculas[0], fechaMatricula: "2000-01-01" };
  assert.equal(validateRecord("matriculas", { estado: "Retirado" }, existing, db).fechaMatricula, existing.fechaMatricula);
  const rejectsDate = (error) => error.status === 422 && Boolean(error.fields.fechaMatricula);
  assert.throws(() => validateRecord("matriculas", existing, {}, db), rejectsDate);
  assert.throws(() => validateRecord("matriculas", { fechaMatricula: "2000-01-02" }, existing, db), rejectsDate);
  assert.throws(() => validateRecord("matriculas", { aprendizId: db.aprendices[1].id }, existing, db), rejectsDate);
});
