const PATHS = {
  play: "M8 5.5v13l11-6.5z",
  pause: "M7 5.5h3.5v13H7zM13.5 5.5H17v13h-3.5z",
  next: "M6 6v12l9-6zM16 6h2.5v12H16z",
  previous: "M18 6v12l-9-6zM8 6H5.5v12H8z",
  expand: "M4 9V4h5v2H6v3zM15 4h5v5h-2V6h-3zM4 15h2v3h3v2H4zM18 15h2v5h-5v-2h3z",
  overlay: "M3 5h18v14H3zm2 2v10h14V7zm1.5 6h11v2.5h-11z",
  timing: "M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12zm-1 2h2v3.6l2.6 1.5-1 1.7L11 12.7z",
  minimize: "M6 11.2h12v1.6H6z",
  maximize: "M6 6h12v12H6zm1.6 1.6v8.8h8.8V7.6z",
  close: "m7.1 6 4.9 4.9L16.9 6 18 7.1 13.1 12l4.9 4.9-1.1 1.1-4.9-4.9L7.1 18 6 16.9l4.9-4.9L6 7.1z",
};

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
);
