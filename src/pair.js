const device = 'repnote:device'
const previous = 'repnote:previous'
// A 32-byte base64url key ends with four significant bits and two zero bits.
const validKey = key => typeof key === 'string' && /^[\w-]{42}[AEIMQUYcgkosw048]$/.test(key)

function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').slice(0, 43)
}

function previousKeys() {
  const keys = JSON.parse(localStorage.getItem(previous) || '[]')
  return keys.filter(validKey)
}

function hasLocalData(key) {
  const prefix = 'repnote:v1:' + key + ':'
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i)
    if (!name?.startsWith(prefix)) continue
    const record = JSON.parse(localStorage.getItem(name))
    if (record?.day || record?.pending) return true
  }
  return false
}

function makeDialog(title, text) {
  const dialog = document.createElement('dialog')
  dialog.id = 'pair-dialog'
  dialog.className = 'pair-dialog'
  dialog.setAttribute('aria-labelledby', 'pair-title')
  dialog.setAttribute('aria-describedby', 'pair-text')
  dialog.innerHTML = `
    <h2 id="pair-title"></h2>
    <p id="pair-text"></p>
    <form method="dialog"><button value="cancel">取消</button></form>`
  dialog.querySelector('h2').textContent = title
  dialog.querySelector('p').textContent = text
  dialog.addEventListener('close', () => dialog.remove(), { once: true })
  document.body.append(dialog)
  return dialog
}

function confirmPair(current) {
  let warning = '仅连接你自己的设备。持有此码的人都能查看和修改你之后的记录。'
  if (current) {
    let hasRecords = true
    try { hasRecords = hasLocalData(current) } catch { /* Warn if storage is unavailable. */ }
    if (hasRecords) warning += '本机已有记录，不会合并到新训练簿。可在设备配对中切回原训练簿。'
  }
  const dialog = makeDialog('连接这份训练簿？', warning)
  dialog.querySelector('form').insertAdjacentHTML('beforeend', '<button id="pair-confirm" value="join">确认连接</button>')
  return new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'join'), { once: true })
    dialog.showModal()
  })
}

async function showPairing(key) {
  const link = location.origin + location.pathname + '#key=' + key
  const dialog = makeDialog('设备配对', '用另一台设备的相机扫码，在常用浏览器中打开并确认连接。')
  const form = dialog.querySelector('form')
  form.insertAdjacentHTML('beforebegin', `
    <div id="pair-qr">正在生成二维码…</div>
    <p id="pair-alert">持有二维码或链接的人都能读写你的记录。请勿转发，清除浏览器数据前请妥善备份。</p>
    <input id="pair-link" aria-label="私人配对链接" readonly hidden>`)
  form.querySelector('button').textContent = '关闭'
  form.insertAdjacentHTML('beforeend', '<button id="pair-copy" type="button">复制私人链接</button>')
  const copy = dialog.querySelector('#pair-copy')
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(link)
      copy.textContent = '已复制'
    } catch {
      const input = dialog.querySelector('input')
      input.hidden = false
      input.value = link
      input.select()
      copy.textContent = '请手动复制'
    }
  }
  const list = document.createElement('div')
  list.id = 'pair-previous'
  let saved = []
  try { saved = previousKeys().filter(item => item !== key) } catch { /* Session only. */ }
  saved.forEach((item, i) => {
    const button = document.createElement('button')
    button.textContent = i === 0 ? '切回上一份训练簿' : '切回之前的训练簿（' + (i + 1) + '）'
    button.onclick = () => {
      try {
        remember(item, key)
        location.reload()
      } catch { window.alert('浏览器无法保存切换结果，当前训练簿未变更。') }
    }
    list.append(button)
  })
  if (list.childElementCount) dialog.append(list)
  dialog.showModal()

  const container = dialog.querySelector('#pair-qr')
  try {
    const { default: createQR } = await import('../assets/qr.js')
    const qr = createQR(0, 'M')
    qr.addData(link)
    qr.make()
    container.innerHTML = qr.createSvgTag({ scalable: true, alt: '私人配对二维码' })
  } catch {
    container.textContent = '二维码加载失败，请复制私人链接。'
  }
}

function remember(next, current) {
  if (current && current !== next) {
    // Back up the old key before switching so a failed write never strands the notebook.
    const kept = new Set([current, ...previousKeys()])
    kept.delete(next)
    localStorage.setItem(previous, JSON.stringify([...kept]))
  }
  localStorage.setItem(device, next)
}

function activeKey() {
  try {
    const stored = localStorage.getItem(device)
    if (validKey(stored)) return stored
  } catch { /* Session-only devices have no shared key to follow. */ }
}

function followDevice(key) {
  // Edits are cached under the old key immediately. Reloading also triggers
  // pagehide to flush outstanding writes before opening the other notebook.
  function check() {
    const active = activeKey()
    if (active && active !== key) location.reload()
  }
  window.addEventListener('storage', event => {
    if (event.key === device) check()
  })
  window.addEventListener('pageshow', check)
  check()
}

export async function setupPairing() {
  const candidate = location.hash.slice(5)
  const pairing = location.hash.startsWith('#key=')
  if (pairing) history.replaceState(history.state, '', location.pathname + location.search)
  window.addEventListener('hashchange', () => {
    if (location.hash.startsWith('#key=')) location.reload()
  })

  let current = activeKey()
  let join = false
  if (pairing) {
    if (!validKey(candidate)) window.alert('配对链接不完整，请重新扫码。')
    else if (candidate !== current) join = await confirmPair(current)
    // Another tab may have switched notebooks while confirmation was open.
    current = activeKey()
  }
  const key = join ? candidate : current || newKey()
  try {
    if (key !== current) remember(key, current)
    followDevice(key)
  } catch {
    window.alert('浏览器无法记住设备。关闭页面前，请在设备配对中备份本次私人链接。')
  }
  document.querySelector('#pair').addEventListener('click', () => showPairing(key))
  return key
}
