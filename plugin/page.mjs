function positiveInteger(value) {
  const text = String(value).trim()
  if (!/^[0-9]{1,19}$/.test(text)) return null
  const count = BigInt(text)
  return count > 0n && count <= 9223372036854775807n ? count : null
}

export function generate({ mode, windowSize, percent, tokens }) {
  let limit
  let basis
  if (mode === 'percent') {
    basis = positiveInteger(windowSize)
    const ratio = positiveInteger(percent)
    if (!basis) return { error: '请填写模型上下文窗口的 token 整数。' }
    if (!ratio || ratio >= 100n) return { error: '请填写 1 到 99 的整数百分比，给模型输出预留空间。' }
    limit = basis * ratio / 100n
  } else if (mode === 'tokens') {
    limit = positiveInteger(tokens)
  } else {
    return { error: '请选择计算方式。' }
  }
  if (!limit) return { error: '阈值须为正整数，请用完整数字填写 token 数。' }
  const snippet = `model_auto_compact_token_limit = ${limit}\nmodel_auto_compact_token_limit_scope = "total"`
  return { snippet, limit: String(limit), reserve: basis ? String(basis - limit) : null }
}

export function mount(root, api) {
  function add(parent, tag, text = '') {
    const node = root.ownerDocument.createElement(tag)
    node.textContent = text
    parent.append(node)
    return node
  }

  function numberField(parent, label, placeholder) {
    const input = add(add(parent, 'label', label), 'input')
    input.inputMode = 'numeric'
    input.autocomplete = 'off'
    input.placeholder = placeholder
    input.oninput = update
    return input
  }

  const main = add(root, 'article')
  main.className = 'compaction'
  add(main, 'small', '原生 Codex  ·  Host 用户配置')
  add(main, 'h1', '自动压缩配置助手')
  add(main, 'p', '应用或撤销后，请等任务完成，完整重启 Host 和原生 app-server，再开新对话。插件不会重启进程或立即压缩。')
  const host = add(main, 'section')
  add(host, 'strong', '1  核对运行引擎的 Host')
  const location = add(host, 'code', '正在获取候选目录…')
  const origin = add(host, 'p')
  add(host, 'p', 'Host 0.45.0 未提供引擎实际目录。请核对 --codex-home、CODEX_HOME 和远程机器。共享该文件的客户端都会受影响。无法确认时请勿继续。')
  const confirm = add(host, 'button', '确认这是引擎目录，读取两项')
  const refresh = add(host, 'button', '刷新位置')
  refresh.className = 'secondary'
  const old = add(host, 'output')
  const editor = add(main, 'section')
  add(editor, 'strong', '2  预览变更')
  const mode = add(add(editor, 'label', '阈值设置方式'), 'select')
  add(mode, 'option', '按窗口比例换算').value = 'percent'
  add(mode, 'option', '直接指定 token 数').value = 'tokens'
  mode.value = 'percent'
  const calculated = add(editor, 'div')
  const windowSize = numberField(calculated, '窗口大小（token）', '例如 272000')
  const percent = numberField(calculated, '目标比例（%）', '1–99')
  percent.value = '80'
  const absolute = add(editor, 'div')
  const tokens = numberField(absolute, '自动压缩阈值（token）', '例如 217600')
  const hint = add(editor, 'p')
  const summary = add(editor, 'output')
  summary.setAttribute('aria-live', 'polite')
  const preview = add(editor, 'textarea')
  preview.readOnly = true
  preview.spellcheck = false
  preview.rows = 2
  preview.wrap = 'off'
  preview.setAttribute('aria-label', '待应用的两个顶级键')
  const restore = add(editor, 'p')
  const apply = add(editor, 'button', '应用配置')
  const undo = add(editor, 'button', '撤销上次应用')
  undo.className = 'secondary'
  for (const button of [confirm, refresh, apply, undo]) button.type = 'button'
  const note = add(editor, 'output')
  note.setAttribute('aria-live', 'polite')
  const fallback = add(main, 'p', '自定义目录或后台不可用时，请在 Host 机器解压正式 ZIP，按 README 用 setup.mjs 选择目录或直接应用、撤销。无需编辑 TOML。')
  const errors = {
    changed: '文件或目录已变化。请刷新位置后重新确认。',
    syntax: 'TOML 无效或包含暂不支持的语法。未执行配置替换。',
    busy: '另一项写入可能正在进行，请稍后重新确认。',
    platform: '仅支持 macOS 和 Linux 上的本地文件。',
    unsafe: '目录、配置或备份无法安全访问。请检查权限、链接和文件状态。',
    request: '参数无效，请重新确认。',
    unverified: '写入后未能核实结果，请重新读取。'
  }
  const display = pair => `阈值 ${pair[0] ?? '未设置'} · 范围 ${pair[1] ?? '未设置'}`
  let candidate
  let current
  let busy = false
  let disposed = false
  let config
  async function run(method, params) {
    if (busy || disposed || api.signal.aborted) return
    busy = true
    note.textContent = ''
    if (method === 'locate') {
      candidate = current = null
      location.textContent = '正在获取候选目录…'
      origin.textContent = ''
    }
    update()
    try {
      const reply = await api.backend.invoke(method, params)
      if (api.signal.aborted || disposed) return
      if (reply.error) throw new Error(reply.error)
      if (method === 'locate') {
        candidate = reply
        location.textContent = reply.path
        origin.textContent = reply.selected ? 'Host 账户在本机选择的目录。' : 'Host 账户的默认候选目录，尚未确认。'
      } else {
        current = reply
        if (reply.result === 'unchanged') note.textContent = '两项已一致，本次未写入。'
        if (reply.result === 'applied' || reply.result === 'undone') {
          note.textContent = `${reply.result === 'applied' ? '已应用' : '已撤销'}并读回核对。请等任务结束后重启 Host 和引擎。`
        }
      }
    } catch (error) {
      current = null
      if (!candidate) location.textContent = '无法确定目标位置'
      note.textContent = Object.hasOwn(errors, error?.message) ? errors[error.message] : '后台未授权或调用失败，无法确认结果。请重新读取。'
    } finally {
      busy = false
      if (!disposed) update()
    }
  }
  refresh.onclick = () => run('locate')
  confirm.onclick = () => !confirm.disabled && run('preview', { target: candidate.target })
  apply.onclick = () => !apply.disabled && run('apply', { target: candidate.target, revision: current.revision, limit: config.limit })
  undo.onclick = () => !undo.disabled && run('undo', { target: candidate.target, revision: current.revision })

  function update(event) {
    if (event) note.textContent = ''
    const direct = mode.value === 'tokens'
    calculated.hidden = direct
    absolute.hidden = !direct
    hint.textContent = direct ? '请使用低于实际可用窗口的阈值，给输出预留空间。' :
      '按实际可用窗口换算并向下取整。比例只用于计算固定值，无法保证恰好在该比例触发。请勿填入累计消耗或理论最大值。'
    config = generate({ mode: mode.value, windowSize: windowSize.value, percent: percent.value, tokens: tokens.value })
    preview.value = config.snippet ?? ''
    preview.hidden = !config.snippet
    old.textContent = current ? `当前${current.exists ? '' : '（将新建文件）'} · ${display(current.pair)}` : '尚未读取配置'
    restore.textContent = current?.undo ? `撤销将恢复 · ${display(current.undo)}` : '仅备份上次应用前的两项。后续改过这两项时无法直接撤销。'
    for (const input of [mode, windowSize, percent, tokens]) input.disabled = busy
    confirm.disabled = busy || !candidate
    refresh.disabled = busy
    apply.disabled = busy || !config.snippet || !current
    undo.disabled = busy || !current?.undo
    fallback.hidden = !!current
    summary.textContent = config.error ?? `固定阈值 ${config.limit} token` +
      (direct ? '' : ` · 按输入窗口预留 ${config.reserve} token`)
  }
  mode.onchange = update
  void run('locate')
  add(main, 'footer', 'total 按完整活动上下文计数。固定值不随模型变化，项目和启动参数可覆盖设置。停用或卸载插件不会撤销。已离线验证 codex-cli 0.177.3 的配置读取。')

  function dispose() {
    disposed = true
    api.signal.removeEventListener('abort', dispose)
    main.remove()
  }
  api.signal.addEventListener('abort', dispose, { once: true })
  if (api.signal.aborted) dispose()
  return dispose
}
