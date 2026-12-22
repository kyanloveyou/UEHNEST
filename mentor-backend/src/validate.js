'use strict';
/* Kiểm file gửi dạng base64: đúng bảng mã, đúng cỡ và nội dung đúng loại đã khai (không tin mimeType của trình duyệt). */

const SIGN = {
    'application/pdf': b => b.subarray(0, 1024).includes('%PDF-'),
    'image/png': b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])),
    'image/jpeg': b => b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF,
    'image/webp': b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

/* Trả về câu báo lỗi, hoặc '' nếu file hợp lệ. */
function fileProblem(mimeType, base64, maxBytes) {
    if (!Object.hasOwn(SIGN, mimeType)) return 'Chỉ nhận PDF, PNG, JPEG, WEBP hoặc DOCX';
    const pad = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
    const bytes = base64.length / 4 * 3 - pad;
    if (bytes > maxBytes) return `File quá lớn (tối đa ${Math.floor(maxBytes / 1024 / 1024 * 10) / 10} MB)`;
    if (!base64 || base64.length % 4 || /[^A-Za-z0-9+/]/.test(base64.slice(0, base64.length - pad))) return 'Dữ liệu file không hợp lệ';
    return SIGN[mimeType](Buffer.from(base64.slice(0, 1400), 'base64')) ? '' : 'Nội dung file không đúng với loại file đã khai';
}

module.exports = { fileProblem };
