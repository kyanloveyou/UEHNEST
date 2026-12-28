import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../ueh-dashboard.html', import.meta.url), 'utf8');
const source = html.match(/const maskMail = (e => \{[\s\S]*?\n {12}\});/)[1];
const maskMail = new Function(`return ${source}`)();

test('email UEH được che trước khi lưu lên Firebase', () => {
  assert.equal(maskMail('tenban.31251000099@st.ueh.edu.vn'), 'ten*************99@st.***.edu.vn');
  assert.equal(maskMail('abcde@st.ueh.edu.vn'), '*****@st.***.edu.vn');
  assert.doesNotMatch(html, /email: email\b/);
});
