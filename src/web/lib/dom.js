// Shared DOM helpers for the browser composition root and feature panels.
export const $ = (selector) => document.querySelector(selector);
export const esc = (value) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
