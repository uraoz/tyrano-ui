// ProjectIO — read an existing TyranoScript project and write regenerated files.
//
// Chromium: File System Access API (showDirectoryPicker) gives read + direct
// write-back. Firefox/Safari: fall back to a <input webkitdirectory> FileList
// (read only) + zip download for output. Path resolution mirrors how Tyrano
// resolves graphic/storage refs so canvas sprites show the real art.

const IMG_RE = /\.(png|jpg|jpeg|gif|webp|svg)$/i;

/** Normalize `base/ref` with `..`/`.` segments into a root-relative path. */
export function resolvePath(baseDir, ref) {
  const segs = (baseDir ? baseDir.split('/') : []).concat(ref.split('/'));
  const out = [];
  for (const s of segs) {
    if (s === '' || s === '.') continue;
    if (s === '..') out.pop();
    else out.push(s);
  }
  return out.join('/');
}

class Project {
  constructor() {
    this.rootHandle = null;   // FileSystemDirectoryHandle (Chromium) or null
    this.texts = new Map();   // relPath -> string (.ks etc.)
    this.images = new Map();  // relPath -> blob URL
    this.writable = false;
  }

  get scenarioDir() { return 'data/scenario'; }

  /** Resolve a graphic/storage ref (from a given base dir) to a blob URL, or null. */
  imageURL(ref, baseDir) {
    if (!ref) return null;
    const key = resolvePath(baseDir, ref);
    return this.images.get(key) || null;
  }

  text(relPath) { return this.texts.get(relPath) ?? null; }
}

// ---- File System Access (Chromium) ---------------------------------------

async function walkHandle(dirHandle, prefix, proj) {
  for await (const [name, handle] of dirHandle.entries()) {
    const rel = prefix ? `${prefix}/${name}` : name;
    if (handle.kind === 'directory') {
      // Skip the heavy engine internals we never touch (keeps load fast).
      if (rel === 'tyrano/libs' || rel === 'node_modules') continue;
      await walkHandle(handle, rel, proj);
    } else if (IMG_RE.test(name)) {
      const file = await handle.getFile();
      proj.images.set(rel, URL.createObjectURL(file));
    } else if (name.endsWith('.ks') || name.endsWith('.tjs') || name.endsWith('.html')) {
      // .tjs → data/system/Config.tjs (scWidth/scHeight). .html → the engine's
      // system screens (tyrano/html/menu.html etc.) so we can round-trip them.
      const file = await handle.getFile();
      proj.texts.set(rel, await file.text());
    }
  }
}

export async function openViaPicker() {
  const rootHandle = await window.showDirectoryPicker({ id: 'tyrano-ui', mode: 'readwrite' });
  const proj = new Project();
  proj.rootHandle = rootHandle;
  await walkHandle(rootHandle, '', proj);
  // Probe writability.
  try {
    proj.writable = (await rootHandle.queryPermission({ mode: 'readwrite' })) === 'granted'
      || (await rootHandle.requestPermission({ mode: 'readwrite' })) === 'granted';
  } catch { proj.writable = false; }
  return proj;
}

// ---- FileList fallback (Firefox/Safari) ----------------------------------

export async function openViaFileList(fileList) {
  const proj = new Project();
  const files = [...fileList];
  // webkitRelativePath is "<rootFolder>/data/...". Strip the leading root folder.
  const stripRoot = (p) => p.split('/').slice(1).join('/');
  await Promise.all(files.map(async (f) => {
    const rel = stripRoot(f.webkitRelativePath || f.name);
    if (IMG_RE.test(f.name)) proj.images.set(rel, URL.createObjectURL(f));
    else if (f.name.endsWith('.ks') || f.name.endsWith('.tjs') || f.name.endsWith('.html')) proj.texts.set(rel, await f.text());
  }));
  proj.writable = false;
  return proj;
}

// ---- write-back (Chromium) -----------------------------------------------

async function getDirHandle(root, dirPath) {
  let h = root;
  for (const seg of dirPath.split('/')) h = await h.getDirectoryHandle(seg, { create: true });
  return h;
}

/** Write { 'name.ks': text } into <root>/data/scenario/ (Chromium only). */
export async function writeScenarioFiles(proj, files) {
  if (!proj.rootHandle) throw new Error('write-back needs a directory opened via the picker');
  const dir = await getDirHandle(proj.rootHandle, proj.scenarioDir);
  for (const [name, text] of Object.entries(files)) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(new Blob([text], { type: 'text/plain' })); // UTF-8, no BOM
    await w.close();
  }
}

/**
 * Write { rootRelPath: string | Blob | Uint8Array } into the project, creating
 * intermediate directories. Used to write regenerated .ks AND replaced image
 * assets to their `data/image/**` paths in one pass (Chromium only).
 */
export async function writeFiles(proj, files) {
  if (!proj.rootHandle) throw new Error('write-back needs a directory opened via the picker');
  for (const [rel, data] of Object.entries(files)) {
    const parts = rel.split('/');
    const name = parts.pop();
    let dir = proj.rootHandle;
    for (const seg of parts) dir = await dir.getDirectoryHandle(seg, { create: true });
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(typeof data === 'string' ? new Blob([data], { type: 'text/plain' }) : data);
    await w.close();
  }
}

export function supportsPicker() { return typeof window.showDirectoryPicker === 'function'; }
