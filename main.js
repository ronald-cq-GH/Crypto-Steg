// --- State ---
let currentMode = 1;
let m1ImageBytes = null;
let m1ImageName = '';
let m2ImageBytes = null;
let m2HiddenMsg = '';
let m2KeyBytes = null;
let m4KeyBytes = null;

// --- Mode switching ---
function setMode(n) {
  currentMode = n;
  [1,2,3,4].forEach(i => {
    document.getElementById('m'+i).style.display = i===n ? 'block' : 'none';
    document.querySelectorAll('.mode-btn')[i-1].classList.toggle('active', i===n);
  });
}

// --- File helpers ---
function setupFileInput(inputId, nameId, previewId, callback) {
  const input = document.getElementById(inputId);
  const drop = input.parentElement;
  input.addEventListener('change', () => {
    const f = input.files[0];
    if (!f) return;
    document.getElementById(nameId).textContent = f.name;
    if (previewId) {
      const url = URL.createObjectURL(f);
      const img = document.getElementById(previewId);
      img.src = url; img.style.display = 'block';
    }
    const reader = new FileReader();
    reader.onload = e => callback(new Uint8Array(e.target.result), f.name);
    reader.readAsArrayBuffer(f);
  });
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => {
    e.preventDefault(); drop.classList.remove('over');
    const f = e.dataTransfer.files[0];
    if (!f) return;
    document.getElementById(nameId).textContent = f.name;
    if (previewId) {
      const url = URL.createObjectURL(f);
      const img = document.getElementById(previewId);
      img.src = url; img.style.display = 'block';
    }
    const reader = new FileReader();
    reader.onload = ev => callback(new Uint8Array(ev.target.result), f.name);
    reader.readAsArrayBuffer(f);
  });
}

setupFileInput('m1-file','m1-fname','m1-preview',(bytes,name)=>{ m1ImageBytes=bytes; m1ImageName=name; });
setupFileInput('m2-file','m2-fname','m2-preview',(bytes,name)=>{ m2ImageBytes=bytes; });
setupFileInput('m2-kfile','m2-kfname',null,(bytes)=>{ m2KeyBytes=bytes; });
setupFileInput('m4-kfile','m4-kfname',null,(bytes)=>{ m4KeyBytes=bytes; });

// --- AES helpers (Web Crypto API) ---
async function generateAESKey() {
  return await crypto.subtle.generateKey({ name:'AES-CBC', length:256 }, true, ['encrypt','decrypt']);
}
async function exportKeyRaw(key) {
  const raw = await crypto.subtle.exportKey('raw', key);
  return new Uint8Array(raw);
}
async function importKeyRaw(bytes) {
  return await crypto.subtle.importKey('raw', bytes, { name:'AES-CBC' }, false, ['encrypt','decrypt']);
}
async function aesEncrypt(key, text) {
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder();
  const cipherBuf = await crypto.subtle.encrypt({ name:'AES-CBC', iv }, key, enc.encode(text));
  // Prepend IV to ciphertext
  const combined = new Uint8Array(16 + cipherBuf.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipherBuf), 16);
  return toB64(combined);
}
async function aesDecrypt(key, b64) {
  const bytes = fromB64(b64);
  const iv = bytes.slice(0,16);
  const data = bytes.slice(16);
  const dec = await crypto.subtle.decrypt({ name:'AES-CBC', iv }, key, data);
  return new TextDecoder().decode(dec);
}

// Safe base64 encode/decode that doesn't blow the call stack on large arrays
function toB64(bytes) {
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
function fromB64(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function setOutput(id, statusId, bodyId, msg, isErr) {
  const el = document.getElementById(id);
  el.classList.add('show');
  const st = document.getElementById(statusId);
  if (st) { st.textContent = isErr ? 'ERROR' : 'OK'; st.className = 'output-status '+(isErr?'err':'ok'); }
  document.getElementById(bodyId).textContent = msg;
}

function copyOut(id) {
  navigator.clipboard.writeText(document.getElementById(id).textContent);
}

function downloadKey(valId, filename) {
  const b64 = document.getElementById(valId).textContent;
  const bytes = fromB64(b64);
  const blob = new Blob([bytes], { type:'application/octet-stream' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

function downloadBlob(bytes, filename) {
  const blob = new Blob([bytes], { type:'image/jpeg' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
}

// --- Mode 1: Hide message in image ---
async function mode1Run() {
  const text = document.getElementById('m1-text').value;
  const useAES = document.getElementById('m1-aes').checked;
  const out = document.getElementById('m1-out');
  const keyInfo = document.getElementById('m1-key');

  if (!text) { alert('Please enter a message.'); return; }
  if (!m1ImageBytes) { alert('Please select a JPEG image.'); return; }

  let payload = text;
  let keyB64 = null;

  if (useAES) {
    try {
      const key = await generateAESKey();
      const rawKey = await exportKeyRaw(key);
      keyB64 = toB64(rawKey);
      payload = await aesEncrypt(key, text);
    } catch(e) {
      setOutput('m1-out','m1-status','m1-body', 'AES encryption failed: '+e.message, true);
      return;
    }
  }

  // Append payload bytes after JPEG end marker
  const msgBytes = new TextEncoder().encode(payload);
  const combined = new Uint8Array(m1ImageBytes.length + msgBytes.length);
  combined.set(m1ImageBytes, 0);
  combined.set(msgBytes, m1ImageBytes.length);

  // Download stego image
  downloadBlob(combined, 'stego_' + m1ImageName);

  out.classList.add('show');
  document.getElementById('m1-status').textContent = 'SAVED';
  document.getElementById('m1-status').className = 'output-status ok';
  document.getElementById('m1-body').textContent =
    `Message embedded successfully.\nFile: stego_${m1ImageName}\nBytes added: ${msgBytes.length}\nAES encrypted: ${useAES ? 'Yes' : 'No'}${useAES ? '\nCiphertext (base64):\n' + payload : ''}`;

  if (useAES && keyB64) {
    document.getElementById('m1-keyval').textContent = keyB64;
    keyInfo.classList.add('show');
  } else {
    keyInfo.classList.remove('show');
  }
}

// --- Mode 2: Extract from image ---
async function mode2Run() {
  if (!m2ImageBytes) { alert('Please select an image.'); return; }

  // Detect format and find end marker
  // JPEG: ends with 0xFF 0xD9
  // PNG:  ends with IEND chunk trailer 0x49 0x45 0x4E 0x44 0xAE 0x42 0x60 0x82
  const PNG_IEND = [0x49,0x45,0x4E,0x44,0xAE,0x42,0x60,0x82];
  let markerIdx = -1;
  let markerLen = 2; // JPEG marker is 2 bytes

  // Search for PNG IEND first
  for (let i = m2ImageBytes.length - PNG_IEND.length; i >= 0; i--) {
    if (PNG_IEND.every((b,j) => m2ImageBytes[i+j] === b)) {
      markerIdx = i;
      markerLen = PNG_IEND.length;
      break;
    }
  }
  // If not PNG, search for JPEG 0xFF 0xD9
  if (markerIdx === -1) {
    for (let i = m2ImageBytes.length - 2; i >= 0; i--) {
      if (m2ImageBytes[i] === 0xFF && m2ImageBytes[i+1] === 0xD9) { markerIdx = i; markerLen = 2; break; }
    }
  }

  if (markerIdx === -1 || markerIdx + markerLen >= m2ImageBytes.length) {
    setOutput('m2-out','m2-status','m2-body','No hidden message found after image end marker.', true);
    document.getElementById('m2-decrypt-section').style.display = 'none';
    return;
  }

  const hiddenBytes = m2ImageBytes.slice(markerIdx + markerLen);
  m2HiddenMsg = new TextDecoder('utf-8', {fatal:false}).decode(hiddenBytes);

  const out = document.getElementById('m2-out');
  out.classList.add('show');
  document.getElementById('m2-status').textContent = 'FOUND';
  document.getElementById('m2-status').className = 'output-status ok';
  document.getElementById('m2-body').textContent = m2HiddenMsg;

  // Check if it looks like base64 (AES output)
  const b64re = /^[A-Za-z0-9+/]{20,}={0,2}$/;
  const isLikelyEncrypted = b64re.test(m2HiddenMsg.trim());
  document.getElementById('m2-decrypt-section').style.display = isLikelyEncrypted ? 'block' : 'none';
  document.getElementById('m2-dec-out').classList.remove('show');
}

async function mode2Decrypt() {
  let keyBytes = m2KeyBytes;
  const pasteVal = document.getElementById('m2-kpaste').value.trim();
  if (!keyBytes && pasteVal) {
    try { keyBytes = fromB64(pasteVal); } catch(e) {}
  }
  if (!keyBytes) { alert('Please provide the AES key file or paste the base64 key.'); return; }

  try {
    const key = await importKeyRaw(keyBytes);
    const plain = await aesDecrypt(key, m2HiddenMsg.trim());
    const decOut = document.getElementById('m2-dec-out');
    decOut.classList.add('show');
    document.getElementById('m2-dec-body').textContent = plain;
  } catch(e) {
    const decOut = document.getElementById('m2-dec-out');
    decOut.classList.add('show');
    document.getElementById('m2-dec-body').textContent = 'Decryption failed — wrong key or corrupted data.\n' + e.message;
  }
}

// --- Mode 3: AES Encrypt ---
async function mode3Run() {
  const text = document.getElementById('m3-text').value;
  if (!text) { alert('Please enter text to encrypt.'); return; }

  try {
    const key = await generateAESKey();
    const rawKey = await exportKeyRaw(key);
    const keyB64 = toB64(rawKey);
    const cipherB64 = await aesEncrypt(key, text);

    document.getElementById('m3-out').classList.add('show');
    document.getElementById('m3-body').textContent = cipherB64;
    document.getElementById('m3-keyval').textContent = keyB64;
    document.getElementById('m3-key').classList.add('show');
  } catch(e) {
    document.getElementById('m3-out').classList.add('show');
    document.getElementById('m3-body').textContent = 'Encryption failed: ' + e.message;
  }
}

// --- Mode 4: AES Decrypt ---
async function mode4Run() {
  const cipher = document.getElementById('m4-cipher').value.trim();
  if (!cipher) { alert('Please enter ciphertext.'); return; }

  let keyBytes = m4KeyBytes;
  const pasteVal = document.getElementById('m4-kpaste').value.trim();
  if (!keyBytes && pasteVal) {
    try { keyBytes = fromB64(pasteVal); } catch(e) {}
  }
  if (!keyBytes) { alert('Please provide the AES key file or paste the base64 key.'); return; }

  try {
    const key = await importKeyRaw(keyBytes);
    const plain = await aesDecrypt(key, cipher);
    setOutput('m4-out','m4-status','m4-body', plain, false);
  } catch(e) {
    setOutput('m4-out','m4-status','m4-body', 'Decryption failed — wrong key or corrupted ciphertext.\n' + e.message, true);
  }
}
