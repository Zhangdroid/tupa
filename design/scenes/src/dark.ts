export const systemIsDark = () => {
  const { style, dataset } = document.documentElement;
  const chosen = style.colorScheme || dataset.theme;
  return (
    chosen === 'dark' || (chosen !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)
  );
};
