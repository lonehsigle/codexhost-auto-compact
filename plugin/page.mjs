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
  add(main, 'small', '原生 Codex  ·  一次性设置')
  add(main, 'h1', '自动压缩配置助手')
  add(main, 'p', '本页只生成两行配置。手动备份、合并并重启后，由支持这两个键的原生 Codex 按固定 token 阈值管理压缩。无需保留本页。')
  const editor = add(main, 'section')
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
  preview.setAttribute('aria-label', '待手动应用的 TOML 配置')
  const select = add(editor, 'button', '选中配置')
  select.type = 'button'
  const note = add(editor, 'span')
  select.onclick = () => {
    if (select.disabled || api.signal.aborted) return
    preview.focus()
    preview.select()
    note.textContent = '按 ⌘C 或 Ctrl+C 复制。尚未写入配置。'
  }

  function update() {
    const direct = mode.value === 'tokens'
    calculated.hidden = direct
    absolute.hidden = !direct
    hint.textContent = direct ? '请使用低于实际可用窗口的阈值，给输出预留空间。' :
      '按实际可用窗口换算并向下取整。比例只用于计算固定值，无法保证恰好在该比例触发。请勿填入累计消耗或理论最大值。'
    const config = generate({ mode: mode.value, windowSize: windowSize.value, percent: percent.value, tokens: tokens.value })
    preview.value = config.snippet ?? ''
    preview.hidden = !config.snippet
    select.disabled = !config.snippet
    note.textContent = config.snippet ? '仅预览，尚未写入配置。' : ''
    summary.textContent = config.error ?? `固定阈值 ${config.limit} token` +
      (direct ? '' : ` · 按输入窗口预留 ${config.reserve} token`)
  }
  mode.onchange = update
  update()

  add(main, 'h2', '一次应用，后续由引擎处理')
  const steps = add(main, 'ol')
  add(steps, 'li', '确认运行 Host 的机器使用兼容的原生 Codex。备份它的 $CODEX_HOME/config.toml，默认是 ~/.codex/config.toml。Web 用户请在 Host 所在机器操作。')
  add(steps, 'li', '将两行放在文件顶层、第一个 [表] 之前。已有同名顶层键就替换原值，禁止重复。total 按完整活动上下文计数，会改变原有 body_after_prefix 的口径。')
  add(steps, 'li', '保存并等任务结束。完整重启所连的 Host 和原生 app-server，再开新对话。只刷新页面可能复用旧引擎。')
  add(main, 'h2', '生效范围与撤销')
  add(main, 'p', '同一配置下的其他 Codex 客户端也可能受影响。换模型后固定数值不会跟随比例变化。较小的模型窗口、输出预留或配置覆盖会影响实际触发时机，无法指定只在轮末空闲时执行。')
  add(main, 'p', '要恢复原策略，请还原这两项的旧值，原本没有的键直接删除，再重启引擎。停用插件不会撤销文件修改。')
  add(main, 'footer', '已用 macOS 的 codex-cli 0.177.3 离线验证两项配置可读取。插件不会检测你的实际版本或执行压缩。')

  function dispose() {
    api.signal.removeEventListener('abort', dispose)
    main.remove()
  }
  api.signal.addEventListener('abort', dispose, { once: true })
  if (api.signal.aborted) dispose()
  return dispose
}
