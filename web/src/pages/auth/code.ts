/** The digits of a typed or pasted code: "123 456" and "Kod: 123456" both work. */
export const codeDigits = (text: string) => text.replace(/\D/g, "").slice(0, 6);

export const looksLikeEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(text.trim());
