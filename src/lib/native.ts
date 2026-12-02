/**
 * True inside the Android APK, false on the website or the installed web app.
 * Reads the bridge object the APK injects rather than importing @capacitor/core,
 * so the website bundle carries no Capacitor code.
 */
export const isNativeApp = () =>
  typeof window !== 'undefined' && !!(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();

/**
 * Hand a generated file to the user inside the APK. Android's in-app web view
 * ignores browser downloads, so the file is written to the app's cache folder
 * and offered through the share sheet (Drive, Files, email, messaging).
 * Resolves false if the user closes the share sheet without choosing.
 * The plugins load only here, so the website never downloads them.
 */
export async function shareFileNatively(filename: string, content: string): Promise<boolean> {
  const [{ Filesystem, Directory, Encoding }, { Share }] = await Promise.all([
    import('@capacitor/filesystem'),
    import('@capacitor/share'),
  ]);
  const { uri } = await Filesystem.writeFile({ path: filename, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 });
  try {
    await Share.share({ title: filename, files: [uri], dialogTitle: 'Save or send the file' });
    return true;
  } catch (err) {
    // The plugin rejects when the sheet is dismissed; anything else is a real failure.
    if (err instanceof Error && /cancel/i.test(err.message)) return false;
    throw err;
  }
}

/**
 * Android's Back button, the way phone users expect: close an open form or
 * menu first, otherwise go back a screen, and on the overview send the app to
 * the background instead of closing it (closing would drop the user out of
 * whatever they were doing). Web builds never call this.
 */
export async function installBackButton() {
  const { App } = await import('@capacitor/app');
  await App.addListener('backButton', () => {
    if (document.querySelector('.overlay, .menu-pop')) {
      // Modals and menus already close on Escape (the innermost one only).
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    const onOverview = ['', '#', '#/'].includes(location.hash);
    if (onOverview) void App.minimizeApp();
    else if (history.length > 1) history.back();
    else location.hash = '#/';
  });
}
