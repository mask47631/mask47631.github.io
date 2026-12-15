function copyBySelection(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    document.body.appendChild(area);
    area.select();
    area.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(area);
    if (copied) resolve();
    else reject(new Error('copy failed'));
  });
}

export function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    // Clipboard API 被拒绝时退回选区复制
    return navigator.clipboard.writeText(text).catch(() => copyBySelection(text));
  }
  return copyBySelection(text);
}
