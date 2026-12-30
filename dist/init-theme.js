try {
  document.querySelector('meta[name="color-scheme"]').content =
    localStorage.getItem("nanomd-color-scheme") ?? "light dark";
} catch (_) {}
