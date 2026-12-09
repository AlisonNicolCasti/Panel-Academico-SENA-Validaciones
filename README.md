# Panel Académico SENA

Aplicación web local para administrar programas, aprendices, instructores, cursos, matrículas y calificaciones. Incluye validación de formularios en el navegador y el servidor, búsqueda por módulo, fichas móviles y temas claro y oscuro.

## Iniciar el proyecto

Requiere Node.js 22 o posterior. Desde la carpeta del repositorio:

~~~bash
npm start
~~~

Abre [http://localhost:3000](http://localhost:3000). Para detener el servidor, presiona Ctrl+C.

La primera ejecución usa los registros ficticios de message.example.json. El primer cambio se guarda en message.json, que Git ignora. Puedes indicar una base existente con PANEL_DATA_FILE y una carpeta de adjuntos con PANEL_UPLOAD_DIR. Si tienes documentos históricos, respalda la base y los archivos juntos.

En Aprendices, Daniela Demo tiene una matrícula y Mateo Ejemplo está disponible para matricular. Los aprendices y los cursos nuevos requieren un programa. Si un programa tiene aprendices o cursos vinculados, el panel bloquea su eliminación. Los cursos relacionan a sus instructores con el programa. El menú Configuración de la esquina superior derecha permite cambiar el tema.

## Pruebas

~~~bash
npm test
~~~

Las pruebas usan los datos ficticios para comprobar las relaciones por ID y la validación de nombres y fechas.

## Seguridad y configuración

El servidor escucha en la interfaz local. Las operaciones de escritura requieren un token CSRF y tienen un límite por minuto. La aplicación está pensada para uso local y carece de inicio de sesión.

Para activar el CAPTCHA opcional de Cloudflare Turnstile, configura TURNSTILE_SITE_KEY y TURNSTILE_SECRET_KEY en el entorno antes de iniciar. El widget debe permitir el nombre de host que uses. Mantén las claves y los datos de trabajo fuera de Git.
