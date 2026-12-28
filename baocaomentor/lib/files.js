export const MAX_FILE_BYTES = 15 * 1024 * 1024;

export function fileKind({ name = '', type = '' }) {
    const n = name.toLowerCase();
    if (/\.pdf$/.test(n) || type === 'application/pdf') return 'pdf';
    if (/\.docx$/.test(n)) return 'docx';
    if (/\.(txt|md|markdown)$/.test(n) || type === 'text/plain') return 'text';
    return /^image\/(png|jpeg|webp)$/.test(type) ? 'image' : null;
}

export function decodeText(buf) {
    const b = new Uint8Array(buf);
    const utf16 = b[0] === 0xFF && b[1] === 0xFE ? 'utf-16le' : b[0] === 0xFE && b[1] === 0xFF ? 'utf-16be' : null;
    let text = new TextDecoder(utf16 || 'utf-8').decode(b);
    if (text.includes('\0')) throw new Error('File này không phải file chữ. Hãy lưu lại thành .docx, .pdf hoặc .txt.');
    if (!utf16 && (text.match(/\uFFFD/g) || []).length > 3) text = new TextDecoder('windows-1252').decode(b);
    return text;
}
