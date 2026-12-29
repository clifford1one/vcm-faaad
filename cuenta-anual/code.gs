/* ════════════════════════════════════════════════════════════════════════
 * code.gs — Cuenta Anual (Google Apps Script)
 * ════════════════════════════════════════════════════════════════════════
 * Recibe los datos de index.html y los guarda en una planilla:
 *   - Pestaña "Respuestas": 1 fila por docente (con cuántos items puso por sección)
 *   - 1 pestaña por sección (Formacion, Reconocimientos, Publicaciones,
 *     Congresos, Fondos): 1 fila por item.
 * Las pestañas y sus encabezados se crean solas si no existen; si agregas un
 * campo nuevo en el HTML (con name=""), se agrega la columna automáticamente.
 *
 * CONFIGURAR: pon el ID de la planilla (el pedazo de la URL
 *   docs.google.com/spreadsheets/d/<ESTE_ID>/edit) y, si quieres, un correo de aviso.
 * ════════════════════════════════════════════════════════════════════════ */

var SPREADSHEET_ID = '1t3zig1oeyj3riT-lSEHGFE6kGzIMgqTXi9-BHTiM4M0';
var MAIL_AVISO = 'vcm.diseno@mail.udp.cl';
var SECCIONES = ['Formacion', 'Reconocimientos', 'Publicaciones', 'Congresos', 'Fondos'];
// Carpeta de Drive para las fotos de reconocimientos (el ID sale de la URL
// drive.google.com/drive/folders/<ESTE_ID>). Vacío = se crea sola una carpeta
// "Cuenta Anual — Fotos" en tu Drive la primera vez.
var DRIVE_FOLDER_ID = '1iMwiras98_aqmYOvsjKVYpFsej7SiniW';

// Sirve la página
function doGet() {
  return HtmlService
    .createHtmlOutputFromFile('index')
    .setTitle('Cuenta Anual — FaAAD UDP')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// datos = { nombre, email, anio, secciones: { Formacion: [ {campo: valor}, … ], … } }
function guardarCuentaAnual(datos) {
  try {
    var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    var timestamp = Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'dd/MM/yyyy HH:mm:ss');
    var base = { 'Marca temporal': timestamp, 'Nombre': datos.nombre, 'Email': datos.email, 'Año': datos.anio };

    // 1. Fila resumen del docente
    var resumen = Object.assign({}, base);
    SECCIONES.forEach(function (s) {
      resumen[s] = datos.secciones[s] ? datos.secciones[s].length : 'No';
    });
    agregarFila(ss, 'Respuestas', resumen);

    // 2. Un fila por item en la pestaña de su sección
    Object.keys(datos.secciones).forEach(function (seccion) {
      datos.secciones[seccion].forEach(function (item) {
        // Si trae archivos: subirlos a una carpeta y guardar solo el link
        if (item._archivos) {
          var col = seccion === 'Publicaciones' ? 'archivo' : 'fotos';
          item[col] = subirArchivos(item._archivos, datos.anio + ' - ' + datos.nombre + ' - ' + (item.nombre_premio || item.titulo || seccion));
          delete item._archivos;
        }
        agregarFila(ss, seccion, Object.assign({}, base, item));
      });
    });

    // 3. Mails (copia al docente + aviso opcional)
    var cuerpo = resumenHtml(datos);
    MailApp.sendEmail({
      to: datos.email,
      subject: '[FaAAD] Cuenta anual ' + datos.anio + ' recibida',
      htmlBody: '<p>Hola ' + esc(datos.nombre) + ', recibimos tu cuenta anual. Este es el resumen:</p>' + cuerpo
    });
    if (MAIL_AVISO) {
      MailApp.sendEmail({
        to: MAIL_AVISO,
        subject: '[FaAAD] Cuenta anual ' + datos.anio + ': ' + datos.nombre,
        htmlBody: '<p>' + esc(datos.nombre) + ' (' + esc(datos.email) + ') envió su cuenta anual.</p>' + cuerpo +
          '<p><a href="https://docs.google.com/spreadsheets/d/' + SPREADSHEET_ID + '/edit">Ver planilla</a></p>'
      });
    }

    return { exito: true };
  } catch (e) {
    return { exito: false, mensaje: e.toString() };
  }
}

// Agrega obj como fila en la pestaña `nombre`, poniendo cada valor bajo la
// columna cuyo encabezado coincide con la llave. Crea pestaña/columnas si faltan.
function agregarFila(ss, nombre, obj) {
  var hoja = ss.getSheetByName(nombre) || ss.insertSheet(nombre);
  var filtro = hoja.getFilter();
  if (filtro) filtro.remove();   // un filtro activo puede romper appendRow

  var headers = hoja.getLastColumn() ? hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0] : [];
  Object.keys(obj).forEach(function (k) {
    if (headers.indexOf(k) === -1) headers.push(k);
  });
  hoja.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  hoja.appendRow(headers.map(function (h) { return obj[h] !== undefined ? obj[h] : ''; }));
}

// Crea una subcarpeta `nombreCarpeta` y sube ahí los archivos [{name, type, base64}].
// Devuelve el link de la subcarpeta (visible para cualquiera con el link).
function subirArchivos(archivos, nombreCarpeta) {
  var padre;
  if (DRIVE_FOLDER_ID) {
    padre = DriveApp.getFolderById(DRIVE_FOLDER_ID);
  } else {
    var existentes = DriveApp.getFoldersByName('Cuenta Anual — Fotos');
    padre = existentes.hasNext() ? existentes.next() : DriveApp.createFolder('Cuenta Anual — Fotos');
  }
  var carpeta = padre.createFolder(nombreCarpeta);
  archivos.forEach(function (a) {
    carpeta.createFile(Utilities.newBlob(Utilities.base64Decode(a.base64), a.type, a.name));
  });
  try { carpeta.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return carpeta.getUrl();
}

// HTML del mail: una lista por sección
function resumenHtml(datos) {
  return SECCIONES.map(function (s) {
    var items = datos.secciones[s];
    if (!items || !items.length) return '<p><strong>' + s + ':</strong> No</p>';
    return '<p><strong>' + s + ':</strong></p><ul>' + items.map(function (it) {
      return '<li>' + Object.keys(it).filter(function (k) { return it[k]; })
        .map(function (k) { return esc(it[k]); }).join(' · ') + '</li>';
    }).join('') + '</ul>';
  }).join('');
}

// Escapa texto del usuario antes de meterlo en el HTML del mail
function esc(t) {
  return String(t || '').replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}
