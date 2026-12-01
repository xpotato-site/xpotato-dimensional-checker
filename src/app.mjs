import { checkDimensions, formatDimension } from './model.mjs';

const bindings = document.querySelector('#bindings');
const expression = document.querySelector('#expression');
const result = document.querySelector('#result');
const verdict = document.querySelector('#verdict');
const message = document.querySelector('#message');
const locationText = document.querySelector('#location');
const parts = document.querySelector('#parts');
const labels = {
  consistent: '次元は整合しています', mismatch: '次元が一致しません',
  'unknown-unit': '未対応の単位', 'unknown-symbol': '未宣言の記号',
  syntax: '入力の書き方を確認してください', 'offset-unit': '原点の異なる温度単位', limit: '入力の上限に達しました'
};
const examples = {
  force: [bindings.defaultValue, expression.defaultValue],
  sum: ['distance = m\ntime = s', 'distance + time'],
  prefix: ['km = km\nm = m', 'km + m'],
  cycle: ['f = Hz\nt = s', 'f*t']
};

function textElement(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}
function render() {
  const report = checkDimensions(bindings.value, expression.value);
  result.dataset.status = report.status;
  verdict.textContent = labels[report.status];
  message.textContent = report.message;
  locationText.hidden = !report.at;
  if (report.at) {
    const { field, line, start, token } = report.at;
    const fieldName = field === 'bindings' ? `単位欄 ${line} 行目` : '式';
    locationText.textContent = `${fieldName}・${start + 1} 列目　${token ? `「${token}」` : '入力の末尾'}`;
  } else {
    locationText.textContent = '';
  }
  parts.replaceChildren(...report.parts.map(item => {
    const card = document.createElement('div');
    card.className = 'part';
    const signature = formatDimension(item.dimension);
    card.append(textElement('span', 'part-label', item.label), textElement('code', 'term', item.text), textElement('strong', 'signature', `次元　${signature === '1' ? '1（無次元）' : signature}`));
    return card;
  }));
}
for (const field of [bindings, expression]) field.addEventListener('input', render);
for (const button of document.querySelectorAll('[data-example]')) {
  button.addEventListener('click', () => {
    [bindings.value, expression.value] = examples[button.dataset.example];
    render();
  });
}
render();
