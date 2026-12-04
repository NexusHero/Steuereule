/**
 * The page the app's PDF engine runs in a web view (ADR-0122 rule 9). It carries pdf.js itself and talks to the app
 * over messages only: no network, no file access, no address it may load. The web view is the one place in the app
 * with a canvas and a PDF parser; the form viewer draws pages with it, and the receipt reader asks it for the text
 * layer and the XML a ZUGFeRD PDF embeds.
 *
 * The scripts below are plain JavaScript strings, not functions: the app's release bundle does not keep the source of
 * a function, and the page needs its source. `ENGINE_CORE` has no dependency but the pdf.js module it is given, so
 * the tests run it as it is.
 */

/** Page limits of one request, so a hostile or huge file cannot hold the engine. */
export const ENGINE_LIMITS = { maxBytes: 25 * 1024 * 1024, maxPixels: 16_000_000 } as const

export const ENGINE_CORE = `
function createEngine(lib, post, doc) {
  var docs = {};
  var seq = 0;
  function bytesOf(base64) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  function find(id) {
    var found = docs[id];
    if (!found) throw new Error('unknown document');
    return found;
  }
  var handlers = {
    open: async function (m) {
      var bytes = bytesOf(m.data);
      if (bytes.length > ${ENGINE_LIMITS.maxBytes}) throw new Error('document too large');
      var opened = await lib.getDocument({ data: bytes, isEvalSupported: false, disableAutoFetch: true }).promise;
      var id = 'd' + (++seq);
      docs[id] = opened;
      return { docId: id, numPages: opened.numPages };
    },
    page: async function (m) {
      var page = await find(m.docId).getPage(m.page);
      var view = page.getViewport({ scale: 1 });
      var raw = await page.getAnnotations();
      var fields = [];
      for (var i = 0; i < raw.length; i++) {
        var a = raw[i];
        if (typeof a.fieldName === 'string' && a.fieldName.length > 0 && Array.isArray(a.rect)) {
          fields.push({ fieldName: a.fieldName, rect: a.rect, textAlignment: a.textAlignment });
        }
      }
      return { width: view.width, height: view.height, annotations: fields };
    },
    render: async function (m) {
      var page = await find(m.docId).getPage(m.page);
      var scale = m.scale;
      var base = page.getViewport({ scale: 1 });
      if (base.width * base.height * scale * scale > ${ENGINE_LIMITS.maxPixels}) {
        scale = Math.sqrt(${ENGINE_LIMITS.maxPixels} / (base.width * base.height));
      }
      var view = page.getViewport({ scale: scale });
      var canvas = doc.createElement('canvas');
      canvas.width = Math.floor(view.width);
      canvas.height = Math.floor(view.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: view }).promise;
      var uri = canvas.toDataURL('image/png');
      canvas.width = 0;
      canvas.height = 0;
      return { uri: uri };
    },
    text: async function (m) {
      var opened = find(m.docId);
      var pages = [];
      var last = Math.min(opened.numPages, m.maxPages);
      for (var n = 1; n <= last; n++) {
        var content = await (await opened.getPage(n)).getTextContent();
        var items = [];
        for (var i = 0; i < content.items.length; i++) {
          var item = content.items[i];
          items.push({ str: item.str, hasEOL: item.hasEOL, transform: item.transform });
        }
        pages.push(items);
      }
      var attachments = [];
      try {
        var files = typeof opened.getAttachments === 'function' ? await opened.getAttachments() : null;
        var names = files ? Object.keys(files) : [];
        for (var k = 0; k < names.length; k++) {
          var file = files[names[k]];
          if (/\\.xml$/i.test(file.filename)) {
            attachments.push({ filename: file.filename, text: new TextDecoder('utf-8').decode(file.content) });
          }
        }
      } catch (e) {
        /* a broken attachment table is no reason to lose the text */
      }
      return { pages: pages, attachments: attachments };
    },
    close: async function (m) {
      var opened = docs[m.docId];
      delete docs[m.docId];
      if (opened) await opened.destroy();
      return {};
    }
  };
  return async function receive(message) {
    try {
      var run = handlers[message.type];
      if (!run) throw new Error('unknown request');
      post({ id: message.id, ok: true, result: await run(message) });
    } catch (error) {
      post({ id: message.id, ok: false, error: String((error && error.message) || error) });
    }
  };
}
`

/** Loads pdf.js from the two texts the page carries (blob modules, no network) and announces that it is ready. */
export const ENGINE_BOOTSTRAP = `
(function () {
  function post(message) {
    window.ReactNativeWebView.postMessage(JSON.stringify(message));
  }
  function moduleOf(id) {
    return import(URL.createObjectURL(new Blob([document.getElementById(id).textContent], { type: 'text/javascript' })));
  }
  moduleOf('pdfjs-worker')
    .then(function (worker) {
      globalThis.pdfjsWorker = worker;
      return moduleOf('pdfjs-main');
    })
    .then(function (lib) {
      var receive = createEngine(lib, post, document);
      window.__engineReceive = function (json) { receive(JSON.parse(json)); };
      post({ type: 'ready' });
    })
    .catch(function (error) {
      post({ type: 'fatal', error: String((error && error.message) || error) });
    });
})();
`

/**
 * What the engine page may do: run its own scripts and pdf.js's blob module and worker, draw, and nothing else. No
 * `connect-src` beyond blobs, no frames, no forms, no images from anywhere.
 */
export const ENGINE_CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; img-src blob: data:; style-src 'unsafe-inline'; connect-src blob: data:; base-uri 'none'; form-action 'none'"

export function buildEngineHtml(sources: { readonly main: string; readonly worker: string }): string {
  for (const text of [sources.main, sources.worker]) {
    if (/<\/script/i.test(text)) throw new Error('A pdf.js source holds a script end tag and cannot be embedded.')
  }
  return (
    `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${ENGINE_CSP}"></head><body>` +
    `<script type="text/plain" id="pdfjs-worker">${sources.worker}</script>` +
    `<script type="text/plain" id="pdfjs-main">${sources.main}</script>` +
    `<script>${ENGINE_CORE}</script><script>${ENGINE_BOOTSTRAP}</script></body></html>`
  )
}

/** The engine page never navigates: only its own document (about:blank with the html as source) and blob modules. */
export function isEngineAddress(url: string): boolean {
  return url === 'about:blank' || url.startsWith('blob:')
}
