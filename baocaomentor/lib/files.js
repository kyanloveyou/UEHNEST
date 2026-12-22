/* Nhận dạng file người dùng chọn và đọc file chữ (dùng chung cho phần 1 và form thêm nguồn). */
export const MAX_FILE_BYTES = 15 * 1024 * 1024;

/* 'pdf' | 'docx' | 'text' | 'image' | null (không hỗ trợ) */
export function fileKind({ name = '', type = '' }) {
    const n = name.toLowerCase();
    if (/\.pdf$/.test(n) || type === 'application/pdf') return 'pdf';
    if (/\.docx$/.test(n)) return 'docx';
    if (/\.(txt|md|markdown)$/.test(n) || type === 'text/plain') return 'text';
    return /^image\/(png|jpeg|webp)$/.test(type) ? 'image' : null;
}

/* Đọc file chữ: UTF-8, UTF-16 (Notepad "Unicode") hoặc bảng mã cũ. File nhị phân đổi đuôi thì báo lỗi thay vì đổ ra chữ rác. */
export function decodeText(buf) {
    const b = new Uint8Array(buf);
    const utf16 = b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : null;
    let text = new TextDecoder(utf16 || 'utf-8').decode(b);
    if (text.includes('\0')) throw new Error('File này không phải file chữ. Hãy lưu lại thành .docx, .pdf hoặc .txt.');
    if (!utf16 && (text.match(/\uFFFD/g) || []).length > 3) text = new TextDecoder('windows-1252').decode(b);
    return text;
}
