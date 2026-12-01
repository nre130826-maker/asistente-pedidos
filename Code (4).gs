/**
 * ============================================================
 *  ASISTENTE DE VOZ DE PEDIDOS  —  API de SOLO LECTURA
 * ============================================================
 *  Este script NO modifica nada en tu hoja: solo lee.
 *  Recibe una pregunta en la URL (?q=...) y devuelve la
 *  respuesta en formato JSON para que la lea index.html.
 *
 *  Ejemplo de uso:
 *    https://script.google.com/macros/s/XXXX/exec?q=pedidos atrasados
 * ============================================================
 */

// ============================================================
//  1. CONFIGURACIÓN  (lo único que normalmente tendrías que tocar)
// ============================================================
const CONFIG = {
  // ID del archivo de Google Sheets (está en la URL, entre /d/ y /edit)
  SHEET_ID: '17pV5cqHREo_J_zFbp8w14uIy2U8mHOyndpokZl1Uk1A',

  // Cuántos resultados se nombran en voz alta (el resto solo en pantalla)
  MAX_VOZ: 5,

  // Cuántas tarjetas se muestran como máximo en pantalla
  MAX_TARJETAS: 60,

  // Una "Cantidad" mayor a esto se considera error de digitación
  // (por ejemplo un precio escrito en la columna Cantidad): no se suma y se marca "por revisar".
  CANTIDAD_MAXIMA: 10000,

  // De dónde se leen los pedidos: UNA fuente por ÁREA de producción.
  // Cada área = hoja de pedidos + hoja de detalle (productos), unidas por "# solpe" = "IDpedido".
  // Los nombres de columna se comparan sin importar mayúsculas, tildes ni espacios dobles.
  FUENTES: [
    fuente('Salas',      'solicitudpedid', 'Detalle solicitud',     'Fecha de entrega',         'Comentarios'),
    fuente('Colchones',  'Osu-colchones',  'Detalle Osu-colchones', 'Fecha de entrega cliente', 'Comentarios u observaciones'),
    fuente('Base camas', 'Osu Base camas', 'Detalle Base camas',    'Fecha de entrega',         'Comentarios'),
    fuente('Espumas',    'Osu espumas',    'Detalle osuespumas',    'Fecha de entrega',         'Comentarios'),
    fuente('PTO',        'PTO 2',          'Detalle PTO',           'Fecha de entrega cliente', 'Comentarios u observaciones')
  ],

  // De aquí sale el ESTADO de cada pedido (se va actualizando con los reportes de producción).
  // Se toma el ÚLTIMO reporte (la fila más abajo) de cada Área + IDpedido.
  REPORTE: {
    hoja: 'Reporte produccion',
    col: {
      area: 'Área',
      id: 'IDpedido',
      estado: 'Estado reportado',
      comentario: 'Comentario',
      fechaEstimada: 'Fecha estimada',
      fecha: 'Fecha reporte'
    }
  },

  // Si un pedido NO tiene reporte, ¿usar el "Estado" de la tabla del área como respaldo?
  // true  = sí (así los pedidos ya entregados no aparecen como atrasados)
  // false = no: sin reporte, el pedido queda "Sin estado"
  USAR_ESTADO_DE_LA_TABLA_SI_NO_HAY_REPORTE: true
};

// Palabras con las que se reconoce cada área (en la pregunta y en la columna "Área" del reporte)
const AREAS = [
  { nombre: 'Salas',      patron: /\bsalas?\b/ },
  { nombre: 'Colchones',  patron: /\bcolchon(es|era|eria)?\b/ },
  { nombre: 'Base camas', patron: /\bbase ?camas?\b|\bbases? de camas?\b/ },
  { nombre: 'Espumas',    patron: /\bespumas?\b|\bespumera\b/ },
  { nombre: 'PTO',        patron: /\bp ?t ?o\b/ }
];

/** Arma la configuración de un área (las columnas son iguales en todas). */
function fuente(nombre, hojaPedidos, hojaDetalle, colEntrega, colComentarios) {
  return {
    nombre: nombre,
    hojaPedidos: hojaPedidos,
    hojaDetalle: hojaDetalle,
    col: {
      id: 'IDpedido',
      cliente: 'Nombre cliente',
      entrega: colEntrega,
      estado: 'Estado',
      vendedor: 'Vendedor',
      obs: colComentarios
    },
    det: {
      pedido: '# solpe',                 // une el detalle con IDpedido
      pedido2: 'solpe relacion productos', // respaldo si "# solpe" está vacío
      producto: 'Producto',
      descripcion: 'Descripcion producto', // basta con el inicio del nombre
      cantidad: 'Cantidad'
    }
  };
}

// Ejemplos que se dicen cuando el asistente no entiende
const EJEMPLOS = [
  '¿Qué pedidos están atrasados?',
  '¿Qué pedidos de salas están atrasados?',
  '¿Qué se entrega esta semana en colchones?',
  '¿Cuántos pedidos hay en producción?',
  '¿Qué pedidos están pendientes en base camas?',
  '¿Qué lleva el pedido 1723?',
  '¿Cómo va el pedido de Julio Amaya?',
  '¿Cuántas láminas hay en espumas?'
];

// Palabras que no ayudan a identificar un cliente o un producto
const PALABRAS_VACIAS = (
  'como va van vamos el la los las lo le de del al a que pedido pedidos orden ordenes ' +
  'cliente clienta estado esta estan hay mi me dime dame decir sobre para por un una unos unas ' +
  'senor senora don dona sr sra tela telas color colores lleva llevan tiene tienen cual cuales ' +
  'es son y en con se su sus informacion info consulta consultar quiero saber porfa favor hola ' +
  'oye buenas buenos dias tardes noches ver mostrar muestrame cuanto cuantos cuanta cuantas total ' +
  'pedida pedidas pedido unidad unidades vendido vendidos vendida vendidas numero id descripcion ' +
  'material materiales producto productos ya hasta ahora hoy cuando'
).split(' ');

// ============================================================
//  2. PUNTO DE ENTRADA DE LA API
// ============================================================

/** Se ejecuta cuando alguien abre la URL /exec. */
function doGet(e) {
  const pregunta = (e && e.parameter && e.parameter.q) ? String(e.parameter.q) : '';
  let resultado;
  try {
    resultado = pregunta
      ? responder(pregunta)
      : { ok: true, respuesta: 'La API del asistente está funcionando. Envía una pregunta con ?q=', tarjetas: [] };
  } catch (err) {
    resultado = {
      ok: false,
      respuesta: 'Hubo un problema leyendo los pedidos. Intenta de nuevo en un momento.',
      error: String(err && err.message ? err.message : err),
      tarjetas: []
    };
  }
  resultado.pregunta = pregunta;
  return ContentService
    .createTextOutput(JSON.stringify(resultado))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * Ejecútala desde el editor (botón ▶ Ejecutar) para AUTORIZAR el script
 * y ver respuestas de prueba en el "Registro de ejecución".
 */
function probar() {
  verificarColumnas();
  const preguntas = [
    '¿Qué pedidos están atrasados?',
    '¿Qué pedidos de salas están atrasados?',
    '¿Qué pedidos se entregan hoy?',
    '¿Qué se entrega esta semana en colchones?',
    '¿Cuántos pedidos hay en producción?',
    '¿Qué pedidos están pendientes en base camas?',
    '¿Qué lleva el pedido 1723?',
    '¿Cómo va el pedido de Julio Amaya?',
    '¿Cuántas láminas hay en espumas?',
    '¿Cuántos pedidos hay en PTO?',
    'hola qué más'
  ];
  preguntas.forEach(function (p) {
    const r = responder(p);
    Logger.log('❓ ' + p + '\n💬 ' + r.respuesta + '\n   (' + r.tarjetas.length + ' tarjetas)\n');
  });
}

/** Revisa que todas las columnas de CONFIG existan en las hojas. */
function verificarColumnas() {
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  CONFIG.FUENTES.forEach(function (f) {
    [[f.hojaPedidos, f.col], [f.hojaDetalle, f.det]].forEach(function (par) {
      const hoja = ss.getSheetByName(par[0]);
      if (!hoja) { Logger.log('❌ No existe la hoja: ' + par[0]); return; }
      const enc = hoja.getRange(1, 1, 1, hoja.getLastColumn()).getValues()[0];
      Object.keys(par[1]).forEach(function (k) {
        const i = buscarColumna(enc, par[1][k]);
        Logger.log((i < 0 ? '❌ Falta' : '✅') + ' [' + par[0] + '] ' + par[1][k]);
      });
    });
  });
  const hr = ss.getSheetByName(CONFIG.REPORTE.hoja);
  if (!hr) { Logger.log('❌ No existe la hoja: ' + CONFIG.REPORTE.hoja); return; }
  const encR = hr.getRange(1, 1, 1, hr.getLastColumn()).getValues()[0];
  Object.keys(CONFIG.REPORTE.col).forEach(function (k) {
    const i = buscarColumna(encR, CONFIG.REPORTE.col[k]);
    Logger.log((i < 0 ? '❌ Falta' : '✅') + ' [' + CONFIG.REPORTE.hoja + '] ' + CONFIG.REPORTE.col[k]);
  });
}

// ============================================================
//  3. CEREBRO: entiende la pregunta y elige qué responder
// ============================================================

function responder(pregunta) {
  let q = normalizar(pregunta);
  if (!q) return ayuda('No escuché ninguna pregunta.');
  if (/\b(ayuda|ejemplos?|que puedo preguntar)\b/.test(q)) return ayuda('');

  const todos = cargarDatos();

  // ¿Preguntó por un área? (salas, colchones, base camas, espumas, PTO)
  const area = detectarArea(q);
  let datos = todos;
  if (area) {
    q = q.replace(area.patron, ' ').replace(/\b(en|de|del|para|area)\s*$/, '').replace(/\s+/g, ' ').trim();
    datos = { hoy: todos.hoy, pedidos: todos.pedidos.filter(function (p) { return p.fuente === area.nombre; }) };
  }
  const r = responderSobre(datos, q, pregunta, area);
  if (area && r.tipo !== 'ayuda') {
    r.respuesta = 'En ' + area.nombre + ': ' + r.respuesta.charAt(0).toLowerCase() + r.respuesta.slice(1);
  }
  return r;
}

function responderSobre(datos, q, pregunta, area) {
  const quiereTela = /\b(tela|telas|color|colores|descripcion|material)\b/.test(q);

  // a) Atrasados
  if (/(atrasad|retrasad|vencid|demorad|incumplid|\btarde\b)/.test(q)) return atrasados(datos);

  // b) Entregas por fecha (hoy, mañana, esta semana...)
  const rango = rangoFechas(q, datos.hoy);
  if (rango) return porFecha(datos, rango);

  // c) Por estado (en producción, pendientes, entregados, sin estado...)
  const est = estadoPedido(q);
  if (est) return porEstado(datos, est, /\bcuant/.test(q));

  // d) "¿Cuántos/cuántas ...?" → total de un producto (o resumen)
  if (/\bcuant/.test(q)) return totalProducto(datos, q, area);

  // e) Por número de pedido
  const id = extraerId(pregunta);
  if (id) {
    const encontrados = datos.pedidos.filter(function (p) { return p.id === id; });
    if (!encontrados.length) {
      return { ok: true, tipo: 'pedido', respuesta: 'No encontré el pedido número ' + id + '. Revisa el número e intenta de nuevo.', tarjetas: [] };
    }
    return quiereTela ? telas(encontrados, 'el pedido ' + id) : detallePedido(encontrados, id);
  }

  // f) Por cliente (búsqueda aproximada)
  const cli = buscarClientes(datos, q);
  if (cli.pedidos.length) {
    return quiereTela ? telas(cli.pedidos, cli.nombres.join(' y ')) : estadoCliente(cli);
  }

  // g) Solo dijo el área ("salas", "pedidos de colchones") → resumen del área
  if (area && !tokens(q).filter(function (t) { return PALABRAS_VACIAS.indexOf(t) < 0; }).length) {
    return totalProducto(datos, '', area);
  }

  return ayuda('No entendí la pregunta.');
}

function detectarArea(q) {
  for (let i = 0; i < AREAS.length; i++) if (AREAS[i].patron.test(q)) return AREAS[i];
  return null;
}

// ============================================================
//  4. RESPUESTAS
// ============================================================

function ayuda(prefijo) {
  const txt = (prefijo ? prefijo + ' ' : '') + 'Puedes preguntar, por ejemplo: ' + EJEMPLOS[1] + ' o ' + EJEMPLOS[5];
  return { ok: true, tipo: 'ayuda', respuesta: txt, tarjetas: [], sugerencias: EJEMPLOS };
}

function atrasados(datos) {
  // Primero los que SÍ tienen estado (los más importantes), luego los que no tienen estado.
  const lista = datos.pedidos
    .filter(function (p) { return p.dia !== null && p.dia < datos.hoy && p.cat !== 'entregado'; })
    .sort(function (a, b) {
      const sa = a.cat === 'sin' ? 1 : 0, sb = b.cat === 'sin' ? 1 : 0;
      return (sa - sb) || (a.dia - b.dia);
    });
  if (!lista.length) return { ok: true, tipo: 'atrasados', respuesta: 'No hay pedidos atrasados. ¡Todo al día!', tarjetas: [] };

  const conEstado = lista.filter(function (p) { return p.cat !== 'sin'; });
  const sinEstado = lista.length - conEstado.length;
  let txt = 'Hay ' + plural(lista.length, 'pedido atrasado', 'pedidos atrasados') + '.';
  if (sinEstado) txt += ' ' + plural(sinEstado, 'no tiene', 'no tienen') + ' estado registrado.';
  const aNombrar = conEstado.length ? conEstado : lista;
  txt += ' ' + nombrar(aNombrar, function (p) {
    return 'Pedido ' + p.id + areaVoz(datos, p) + ' de ' + p.cliente + ', ' + estadoVoz(p) + ', con ' + plural(datos.hoy - p.dia, 'día', 'días') + ' de atraso';
  });
  if (conEstado.length && sinEstado) txt = txt.replace(/ Y \d+ más en pantalla\.$/, '') + ' El resto lo ves en pantalla.';
  return paquete('atrasados', txt, lista, datos);
}

function porFecha(datos, rango) {
  const lista = datos.pedidos
    .filter(function (p) { return p.dia !== null && p.dia >= rango.desde && p.dia <= rango.hasta; })
    .sort(function (a, b) { return a.dia - b.dia; });
  if (!lista.length) return { ok: true, tipo: 'fecha', respuesta: 'No hay pedidos con entrega ' + rango.texto + '.', tarjetas: [] };

  const entregados = lista.filter(function (p) { return p.cat === 'entregado'; }).length;
  let txt = 'Con entrega ' + rango.texto + ' hay ' + plural(lista.length, 'pedido', 'pedidos') + '.';
  if (entregados) txt += ' ' + plural(entregados, 'ya está entregado', 'ya están entregados') + '.';
  const varios = rango.hasta > rango.desde;
  txt += ' ' + nombrar(lista, function (p) {
    return 'Pedido ' + p.id + areaVoz(datos, p) + ' de ' + p.cliente + (varios ? ', el ' + fechaVoz(p.dia) : '') + ', ' + estadoVoz(p);
  });
  return paquete('fecha', txt, lista, datos);
}

function porEstado(datos, est, soloContar) {
  const lista = datos.pedidos
    .filter(function (p) { return est.cats.indexOf(p.cat) >= 0; })
    .sort(function (a, b) { return (a.dia === null ? 1e9 : a.dia) - (b.dia === null ? 1e9 : b.dia); });
  if (!lista.length) return { ok: true, tipo: 'estado', respuesta: 'No hay pedidos ' + est.texto + '.', tarjetas: [] };

  let txt = 'Hay ' + plural(lista.length, 'pedido ' + est.texto.replace(/^(\w+?)s\b/, '$1'), 'pedidos ' + est.texto) + '.';
  if (est.clave === 'pendiente') {
    const sinEst = lista.filter(function (p) { return p.cat === 'sin'; }).length;
    if (sinEst) txt += ' ' + plural(sinEst, 'no tiene', 'no tienen') + ' ningún estado todavía.';
  }
  if (!soloContar) {
    txt += ' ' + nombrar(lista, function (p) { return 'Pedido ' + p.id + areaVoz(datos, p) + ' de ' + p.cliente; });
  } else if (lista.length > 0) {
    txt += ' Los ves en pantalla.';
  }
  return paquete('estado', txt, lista, datos);
}

function detallePedido(pedidos, id) {
  let txt = pedidos.length > 1
    ? 'El pedido ' + id + ' está en ' + pedidos.length + ' áreas: ' + unirY(pedidos.map(function (p) { return p.fuente; })) + '. '
    : '';
  txt += pedidos.map(function (p) {
    return (pedidos.length > 1 ? 'En ' + p.fuente + ', de ' + p.cliente + '. ' : 'El pedido ' + id + ' es de ' + p.cliente + ', área ' + p.fuente + '. ') +
      'Estado: ' + estadoVoz(p) + '. ' +
      (p.dia !== null ? 'Entrega: ' + fechaVoz(p.dia) + '. ' : 'Sin fecha de entrega. ') +
      'Lleva ' + productosVoz(p) + '.' + reporteVoz(p);
  }).join(' ');
  return paquete('pedido', txt, pedidos, null);
}

function estadoCliente(cli) {
  // Primero los que no están entregados, luego por fecha de entrega
  const lista = cli.pedidos.slice().sort(function (a, b) {
    const ea = a.cat === 'entregado' ? 1 : 0, eb = b.cat === 'entregado' ? 1 : 0;
    if (ea !== eb) return ea - eb;
    return (b.dia || 0) - (a.dia || 0);
  });
  let txt = '';
  if (!cli.exacto) txt += 'No encontré exactamente a "' + cli.buscado + '". Lo más parecido: ' + unirY(cli.nombres.slice(0, CONFIG.MAX_VOZ)) + '. ';
  else if (cli.nombres.length > 1) txt += 'Encontré varios clientes parecidos: ' + unirY(cli.nombres.slice(0, CONFIG.MAX_VOZ)) + '. ';
  txt += (lista.length === 1 ? 'Tiene 1 pedido. ' : 'Hay ' + lista.length + ' pedidos. ');
  txt += nombrar(lista, function (p) {
    return 'Pedido ' + p.id + ' en ' + p.fuente + (cli.nombres.length > 1 ? ' de ' + p.cliente : '') + ': ' + estadoVoz(p) +
      (p.dia !== null ? ', entrega el ' + fechaVoz(p.dia) : ', sin fecha de entrega') +
      ', lleva ' + productosVoz(p) + (p.reporte ? '.' + reporteVoz(p).replace(/\.$/, '') : '');
  });
  return paquete('cliente', txt, lista, null);
}

function telas(pedidos, quien) {
  const partes = [], vistos = {};
  pedidos.forEach(function (p) {
    p.productos.forEach(function (d) {
      const k = p.fuente + p.id + '|' + d.nombre + '|' + d.descripcion;
      if (d.descripcion && !vistos[k]) { vistos[k] = true; partes.push({ p: p, d: d }); }
    });
  });
  if (!partes.length) {
    return paquete('tela', 'Los productos ' + deQuien(quien) + ' no tienen descripción escrita, así que no sé qué tela llevan.', pedidos, null);
  }
  let txt = 'Esto dice la descripción ' + deQuien(quien) + '. ';
  txt += nombrar(partes, function (x) {
    return (pedidos.length > 1 ? 'Pedido ' + x.p.id + ', ' : '') + x.d.nombre + ': ' + recortar(x.d.descripcion, 160);
  });
  return paquete('tela', txt, pedidos, null);
}

function totalProducto(datos, q, area) {
  const palabras = tokens(q).filter(function (t) { return PALABRAS_VACIAS.indexOf(t) < 0; });

  // "¿Cuántos pedidos hay?" sin producto → resumen por estado (y por área si no se pidió una)
  if (!palabras.length) {
    const c = { proceso: 0, producido: 0, parcial: 0, entregado: 0, sin: 0, otro: 0 };
    datos.pedidos.forEach(function (p) { c[p.cat]++; });
    const pendientes = datos.pedidos.length - c.entregado;
    let txt = 'Hay ' + plural(datos.pedidos.length, 'pedido', 'pedidos') + ': ' +
      c.entregado + ' entregados y ' + pendientes + ' pendientes por entregar' +
      (pendientes ? ' (' + c.proceso + ' en producción, ' + c.producido + ' producidos en bodega, ' + c.sin + ' sin ningún estado' +
        (c.parcial ? ', ' + c.parcial + ' con entrega parcial' : '') + (c.otro ? ', ' + c.otro + ' con otro estado' : '') + ')' : '') + '.';
    if (!area) {
      const porArea = {};
      datos.pedidos.forEach(function (p) {
        porArea[p.fuente] = porArea[p.fuente] || 0;
        if (p.cat !== 'entregado') porArea[p.fuente]++;
      });
      txt += ' Pendientes por área: ' + CONFIG.FUENTES.map(function (f) { return f.nombre + ' ' + (porArea[f.nombre] || 0); }).join(', ') + '.';
    }
    const lista = datos.pedidos.filter(function (p) { return p.cat !== 'entregado'; })
      .sort(function (a, b) { return (a.dia === null ? 1e9 : a.dia) - (b.dia === null ? 1e9 : b.dia); });
    return paquete('resumen', txt, lista, datos);
  }

  // Buscar productos cuyo nombre contenga TODAS las palabras dichas (con tolerancia)
  const porProducto = {};
  datos.pedidos.forEach(function (p) {
    p.productos.forEach(function (d) {
      const tk = tokens(d.nombre);
      const coincide = palabras.every(function (w) { return tk.some(function (t) { return parecido(w, t); }); });
      if (!coincide) return;
      const g = porProducto[d.nombre] || (porProducto[d.nombre] = { nombre: d.nombre, total: 0, pendiente: 0, revisar: 0, pedidos: {} });
      g.total += d.cantidad || 0;
      if (d.revisar) g.revisar++;
      if (p.cat !== 'entregado') g.pendiente += d.cantidad || 0;
      g.pedidos[p.fuente + '|' + p.id] = p;
    });
  });
  const grupos = Object.keys(porProducto).map(function (k) { return porProducto[k]; })
    .sort(function (a, b) { return b.total - a.total; });

  if (!grupos.length) {
    return ayuda('No encontré productos que se llamen "' + palabras.join(' ') + '".');
  }

  const pedidosUnicos = {};
  grupos.forEach(function (g) { Object.keys(g.pedidos).forEach(function (k) { pedidosUnicos[k] = g.pedidos[k]; }); });
  const lista = Object.keys(pedidosUnicos).map(function (k) { return pedidosUnicos[k]; });

  let txt;
  if (grupos.length === 1) {
    const g = grupos[0];
    txt = 'De ' + g.nombre + ' hay ' + numero(g.total) + ' en total, en ' + plural(Object.keys(g.pedidos).length, 'pedido', 'pedidos') +
      '. Sin entregar: ' + numero(g.pendiente) + '.' +
      (g.revisar ? ' Ojo: ' + plural(g.revisar, 'pedido tiene', 'pedidos tienen') + ' una cantidad por revisar que no sumé.' : '');
  } else {
    const total = grupos.reduce(function (s, g) { return s + g.total; }, 0);
    txt = 'Encontré ' + grupos.length + ' productos parecidos, con ' + numero(total) + ' unidades en total. ' +
      nombrar(grupos, function (g) { return g.nombre + ': ' + numero(g.total); });
  }
  const r = paquete('producto', txt, lista, datos);
  r.resumenProductos = grupos.slice(0, 30).map(function (g) {
    return { nombre: g.nombre, total: g.total, pendiente: g.pendiente, pedidos: Object.keys(g.pedidos).length };
  });
  return r;
}

// ============================================================
//  5. LECTURA DE DATOS (solo getValues: nunca escribe)
// ============================================================

function cargarDatos() {
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  const zona = ss.getSpreadsheetTimeZone();
  const pedidos = [];
  const reportes = cargarReportes(ss, zona);

  CONFIG.FUENTES.forEach(function (f) {
    const hp = ss.getSheetByName(f.hojaPedidos);
    const hd = ss.getSheetByName(f.hojaDetalle);
    if (!hp) throw new Error('No existe la hoja "' + f.hojaPedidos + '"');

    // Detalle: agrupar productos por número de pedido
    const productosPorPedido = {};
    if (hd) {
      const vd = hd.getDataRange().getValues();
      const ed = vd.shift();
      const cd = indices(ed, f.det, f.hojaDetalle);
      vd.forEach(function (fila) {
        const idp = normalizarId(fila[cd.pedido]) || (cd.pedido2 >= 0 ? normalizarId(fila[cd.pedido2]) : '');
        const nombre = String(fila[cd.producto] || '').trim();
        if (!idp || !nombre) return;
        let cant = aNumero(fila[cd.cantidad]);
        const revisar = cant > CONFIG.CANTIDAD_MAXIMA;
        if (revisar) cant = 0;
        (productosPorPedido[idp] = productosPorPedido[idp] || []).push({
          nombre: nombre,
          cantidad: cant,
          revisar: revisar ? String(fila[cd.cantidad]) : '',
          descripcion: limpiarTexto(fila[cd.descripcion])
        });
      });
    }

    const vp = hp.getDataRange().getValues();
    const ep = vp.shift();
    const c = indices(ep, f.col, f.hojaPedidos);
    vp.forEach(function (fila) {
      const id = normalizarId(fila[c.id]);
      if (!id) return;
      const dia = aDia(fila[c.entrega], zona);
      const productos = productosPorPedido[id] || [];

      // ESTADO: primero el último reporte de producción; si no hay, la columna Estado de la tabla
      const rep = reportes[f.nombre + '|' + id] || reportes['*|' + id] || null;
      const estadoTabla = limpiarTexto(fila[c.estado]);
      let estadoTxt = '', origen = '';
      if (rep && rep.estado) { estadoTxt = rep.estado; origen = 'reporte'; }
      else if (CONFIG.USAR_ESTADO_DE_LA_TABLA_SI_NO_HAY_REPORTE && estadoTabla) { estadoTxt = estadoTabla; origen = 'tabla'; }

      const notas = [];
      if (rep) {
        notas.push('📣 Reporte' + (rep.fecha ? ' ' + rep.fecha : '') + ': ' + (rep.estado || 'sin estado') +
          (rep.comentario ? ' — ' + rep.comentario : '') +
          (rep.fechaEstimada ? ' · Fecha estimada: ' + rep.fechaEstimada : ''));
      } else if (origen === 'tabla') {
        notas.push('Sin reporte de producción: estado tomado de la tabla ' + f.hojaPedidos);
      } else {
        notas.push('Sin reporte de producción');
      }
      const obsTabla = c.obs >= 0 ? limpiarTexto(fila[c.obs]) : '';
      if (obsTabla) notas.push(obsTabla);

      pedidos.push({
        fuente: f.nombre,                 // el área: Salas, Colchones, Base camas, Espumas o PTO
        id: id,
        cliente: String(fila[c.cliente] || '').trim() || '(sin nombre)',
        estado: estadoTxt || 'Sin estado',
        origenEstado: origen,
        reporte: rep,
        cat: categoriaEstado(estadoTxt),
        dia: dia,
        vendedor: c.vendedor >= 0 ? String(fila[c.vendedor] || '').trim() : '',
        obs: notas.join(' · '),
        areas: [f.nombre],
        productos: productos
      });
    });
  });

  return { pedidos: pedidos, hoy: aDia(new Date(), zona) };
}

/** Lee "Reporte produccion": el último reporte de cada Área + IDpedido (la fila más abajo gana). */
function cargarReportes(ss, zona) {
  const r = {};
  const hoja = ss.getSheetByName(CONFIG.REPORTE.hoja);
  if (!hoja) return r;                         // si la hoja no existe, se sigue sin reportes
  const v = hoja.getDataRange().getValues();
  const enc = v.shift();
  const c = {};
  Object.keys(CONFIG.REPORTE.col).forEach(function (k) { c[k] = buscarColumna(enc, CONFIG.REPORTE.col[k]); });
  if (c.id < 0 || c.estado < 0) return r;
  v.forEach(function (fila) {
    const id = normalizarId(fila[c.id]);
    if (!id) return;
    const area = c.area >= 0 ? detectarArea(normalizar(fila[c.area])) : null;
    const datos = {
      estado: limpiarTexto(fila[c.estado]),
      comentario: c.comentario >= 0 ? limpiarTexto(fila[c.comentario]) : '',
      fechaEstimada: c.fechaEstimada >= 0 ? fechaTexto(aDia(fila[c.fechaEstimada], zona)) : '',
      fecha: c.fecha >= 0 ? fechaTexto(aDia(fila[c.fecha], zona)) : ''
    };
    r[(area ? area.nombre : '*') + '|' + id] = datos;   // las filas de más abajo reemplazan a las de arriba
  });
  return r;
}

/** Convierte los nombres de columna de CONFIG en números de columna. */
function indices(encabezados, mapa, hoja) {
  const r = {};
  Object.keys(mapa).forEach(function (k) {
    r[k] = buscarColumna(encabezados, mapa[k]);
    if (r[k] < 0 && (k === 'id' || k === 'pedido' || k === 'producto' || k === 'cliente')) {
      throw new Error('En la hoja "' + hoja + '" no encuentro la columna "' + mapa[k] + '"');
    }
  });
  return r;
}

function buscarColumna(encabezados, nombre) {
  const objetivo = normalizar(nombre);
  const enc = encabezados.map(function (h) { return normalizar(h); });
  let i = enc.indexOf(objetivo);
  if (i < 0) i = enc.findIndex(function (h) { return h.indexOf(objetivo) === 0; });
  return i;
}

// ============================================================
//  6. AYUDANTES: estados, fechas, texto y búsqueda tolerante
// ============================================================

/** Clasifica el texto del Estado para darle color y contarlo. */
function categoriaEstado(txt) {
  const t = normalizar(txt);
  if (!t) return 'sin';
  if (/parcial/.test(t)) return 'parcial';
  const partes = String(txt).split(',').map(normalizar).filter(String);
  // "Entregado" como valor propio (también "Producido (No entregado) , Entregado") = ya se entregó
  if (partes.some(function (x) { return x === 'entregado'; })) return 'entregado';
  if (/producido/.test(t)) return 'producido';            // está en bodega de producción, sin entregar
  if (/proceso|orden de produccion|fabricando|haciendo/.test(t)) return 'proceso';
  return 'otro';
}

/** ¿La pregunta habla de un estado? */
function estadoPedido(q) {
  if (/pendiente|sin entregar|no (se han|han sido) entregad|por entregar/.test(q)) return { clave: 'pendiente', cats: ['sin', 'proceso', 'producido', 'parcial', 'otro'], texto: 'pendientes por entregar' };
  if (/producido|terminad|listo|bodega/.test(q)) return { clave: 'producido', cats: ['producido'], texto: 'producidos en bodega, sin entregar' };
  if (/(produccion|proceso|fabricando|haciendo)/.test(q)) return { clave: 'produccion', cats: ['proceso'], texto: 'en producción' };
  if (/sin estado|vacio|no tienen estado|sin reporte/.test(q)) return { clave: 'sin', cats: ['sin'], texto: 'sin estado' };
  if (/parcial/.test(q)) return { clave: 'parcial', cats: ['parcial'], texto: 'con entregas parciales' };
  if (/\bentregados?\b|ya se entregaron|ya entregad/.test(q)) return { clave: 'entregado', cats: ['entregado'], texto: 'entregados' };
  return null;
}

/** Detecta "hoy", "mañana", "esta semana", etc. Devuelve un rango de días. */
function rangoFechas(q, hoy) {
  const dSemana = (new Date(hoy * 86400000).getUTCDay() + 6) % 7; // 0 = lunes
  const lunes = hoy - dSemana;
  if (/pasado manana/.test(q)) return { desde: hoy + 2, hasta: hoy + 2, texto: 'pasado mañana' };
  if (/\bmanana\b/.test(q)) return { desde: hoy + 1, hasta: hoy + 1, texto: 'mañana' };
  if (/\bhoy\b/.test(q) && /entreg|sale|salen|despach|para hoy/.test(q)) return { desde: hoy, hasta: hoy, texto: 'hoy' };
  if (/(proxima|siguiente) semana|semana que viene/.test(q)) return { desde: lunes + 7, hasta: lunes + 13, texto: 'la próxima semana' };
  if (/semana/.test(q)) return { desde: lunes, hasta: lunes + 6, texto: 'esta semana' };
  return null;
}

/** Fecha (Date o texto dd/mm/aaaa) → número de día, o null. */
function aDia(v, zona) {
  if (v === '' || v === null || v === undefined) return null;
  let y, m, d;
  if (Object.prototype.toString.call(v) === '[object Date]') {
    if (isNaN(v.getTime())) return null;
    const s = Utilities.formatDate(v, zona, 'yyyy-MM-dd').split('-');
    y = +s[0]; m = +s[1]; d = +s[2];
  } else {
    const mt = String(v).match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
    if (!mt) return null;
    d = +mt[1]; m = +mt[2]; y = +mt[3]; if (y < 100) y += 2000;
  }
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function fechaVoz(dia) {
  const f = new Date(dia * 86400000);
  return f.getUTCDate() + ' de ' + MESES[f.getUTCMonth()];
}

function fechaTexto(dia) {
  if (dia === null) return '';
  const f = new Date(dia * 86400000);
  return ('0' + f.getUTCDate()).slice(-2) + '/' + ('0' + (f.getUTCMonth() + 1)).slice(-2) + '/' + f.getUTCFullYear();
}

/** Arma la respuesta final: texto + tarjetas para la pantalla. */
function paquete(tipo, txt, lista, datos) {
  const hoy = datos ? datos.hoy : null;
  return {
    ok: true,
    tipo: tipo,
    respuesta: txt,
    total: lista.length,
    tarjetas: lista.slice(0, CONFIG.MAX_TARJETAS).map(function (p) {
      return {
        id: p.id,
        fuente: p.fuente,
        cliente: p.cliente,
        estado: p.estado,
        cat: p.cat,
        entrega: fechaTexto(p.dia),
        diasAtraso: (hoy !== null && p.dia !== null && p.dia < hoy && p.cat !== 'entregado') ? hoy - p.dia : 0,
        vendedor: p.vendedor,
        areas: p.areas,
        obs: p.obs,
        productos: p.productos.map(function (d) {
          return { nombre: d.nombre, cantidad: d.cantidad, descripcion: d.descripcion, revisar: d.revisar };
        })
      };
    })
  };
}

/** Nombra máximo MAX_VOZ elementos y avisa cuántos más hay en pantalla. */
function nombrar(lista, fn) {
  const n = CONFIG.MAX_VOZ;
  let txt = lista.slice(0, n).map(fn).join('. ') + '.';
  if (lista.length > n) txt += ' Y ' + (lista.length - n) + ' más en pantalla.';
  return txt;
}

function productosVoz(p) {
  if (!p.productos.length) return 'productos sin detalle registrado';
  const nombres = p.productos.slice(0, 3).map(function (d) {
    return (d.cantidad && d.cantidad !== 1 ? numero(d.cantidad) + ' ' : '') + d.nombre;
  });
  let txt = unirY(nombres);
  if (p.productos.length > 3) txt += ' y ' + plural(p.productos.length - 3, 'producto más', 'productos más');
  return txt;
}

/** Estado dicho en voz alta ("Entregado , En proceso" → "con entrega parcial"). */
function estadoVoz(p) {
  if (p.cat === 'parcial') return 'con entrega parcial';
  return p.estado.toLowerCase().replace(/\s*\(\s*/g, ', ').replace(/\s*\)/g, '').replace(/\s*,\s*,?\s*/g, ', ').replace(/,\s*$/, '');
}

/** Comentario y fecha estimada del último reporte, para decirlos en voz alta. */
/** " en Salas" solo cuando la lista mezcla varias áreas. */
function areaVoz(datos, p) {
  const areas = {};
  datos.pedidos.forEach(function (x) { areas[x.fuente] = true; });
  return Object.keys(areas).length > 1 ? ' en ' + p.fuente : '';
}

function reporteVoz(p) {
  if (!p.reporte) return '';
  let t = '';
  if (p.reporte.comentario) t += ' Comentario del reporte: ' + p.reporte.comentario.replace(/[.\s]+$/, '') + '.';
  if (p.reporte.fechaEstimada) t += ' Fecha estimada: ' + p.reporte.fechaEstimada + '.';
  return t;
}

function deQuien(quien) { return /^el /.test(quien) ? 'del ' + quien.slice(3) : 'de ' + quien; }

function plural(n, uno, varios) { return n + ' ' + (n === 1 ? uno : varios); }
function numero(n) { return String(Math.round(n * 100) / 100).replace('.', ','); }
function unirY(arr) { return arr.length <= 1 ? arr.join('') : arr.slice(0, -1).join(', ') + ' y ' + arr[arr.length - 1]; }
function recortar(s, n) { s = String(s); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s; }
function limpiarTexto(v) { return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim(); }

function aNumero(v) {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v || '').replace(',', '.'));
  return isNaN(n) ? 0 : n;
}

/** IDs: 2160 y "2160" y "2160.0" son el mismo pedido. */
function normalizarId(v) {
  return String(v === null || v === undefined ? '' : v).trim().replace(/\.0+$/, '');
}

/** Saca un número de pedido de la frase. Acepta "3.992" (como lo escribe el dictado). */
function extraerId(texto) {
  const m = String(texto).match(/\d{1,3}(?:[.,]\d{3})+|\d{3,}/g);
  if (!m) return '';
  return m.sort(function (a, b) { return b.length - a.length; })[0].replace(/[.,]/g, '');
}

/** minúsculas, sin tildes, sin signos. */
function normalizar(s) {
  return String(s === null || s === undefined ? '' : s)
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Palabras en singular aproximado ("colchones" → "colchon", "salas" → "sala"). */
function tokens(s) {
  return normalizar(s).split(' ').filter(String).map(singular);
}

function singular(w) {
  if (/^\d+$/.test(w) || w.length <= 3) return w;
  if (/ces$/.test(w)) return w.slice(0, -3) + 'z';
  if (/[nrld]es$/.test(w) && w.length > 5) return w.slice(0, -2);
  if (/s$/.test(w)) return w.slice(0, -1);
  return w;
}

/** ¿Dos palabras se parecen? Tolera errores de dictado. */
function parecido(a, b) {
  if (a === b) return true;
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return false;   // los números deben ser exactos
  if (a.length < 4 || b.length < 4) return false;
  if (b.indexOf(a) === 0 && a.length >= 4) return true;    // "buitra" ≈ "buitrago"
  return similitud(a, b) >= 0.75;
}

function similitud(a, b) {
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

function levenshtein(a, b) {
  const v = [];
  for (let j = 0; j <= b.length; j++) v[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let prev = v[0]; v[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = v[j];
      v[j] = Math.min(v[j] + 1, v[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return v[b.length];
}

/** Busca clientes con nombre parecido a lo que se dijo. */
function buscarClientes(datos, q) {
  const palabras = tokens(q).filter(function (t) { return PALABRAS_VACIAS.indexOf(t) < 0 && !/^\d+$/.test(t); });
  if (!palabras.length) return { nombres: [], pedidos: [] };

  const puntajes = {}, completos = {};
  datos.pedidos.forEach(function (p) {
    const clave = normalizar(p.cliente);
    if (clave in puntajes) return;
    const tk = tokens(p.cliente);
    let suma = 0, aciertos = 0;
    palabras.forEach(function (w) {
      let mejor = 0;
      tk.forEach(function (t) {
        const s = (w === t) ? 1 : (parecido(w, t) ? Math.max(similitud(w, t), 0.8) : 0);
        if (s > mejor) mejor = s;
      });
      if (mejor > 0) { suma += mejor; aciertos++; }
    });
    // Puntaje: qué tanto de lo dicho coincide + un poco por cubrir el nombre completo
    puntajes[clave] = aciertos ? (suma / palabras.length) + 0.1 * (aciertos / tk.length) : 0;
    if (aciertos === palabras.length) completos[clave] = true;
  });

  const mejor = Math.max.apply(null, Object.keys(puntajes).map(function (k) { return puntajes[k]; }).concat([0]));
  if (mejor < 0.5) return { nombres: [], pedidos: [] };

  const elegidos = Object.keys(puntajes).filter(function (k) { return puntajes[k] >= mejor - 0.12; });
  const pedidos = datos.pedidos.filter(function (p) { return elegidos.indexOf(normalizar(p.cliente)) >= 0; });
  // Nombres sin repetir (no importa si están en mayúsculas o minúsculas)
  const nombres = [], vistos = {};
  pedidos.forEach(function (p) {
    const k = normalizar(p.cliente);
    if (!vistos[k]) { vistos[k] = true; nombres.push(p.cliente); }
  });
  const exacto = elegidos.some(function (k) { return completos[k]; });
  return { nombres: nombres, pedidos: pedidos, exacto: exacto, buscado: palabras.join(' ') };
}
