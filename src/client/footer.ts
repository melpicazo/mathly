export function copyrightText(year: number): string {
  return `© ${year} Meijo Industries Ltd`;
}

/** Fill the page footer with the copyright line for the current year. */
export function renderFooter(): void {
  const footer = document.getElementById('footer');
  if (footer) footer.textContent = copyrightText(new Date().getFullYear());
}
