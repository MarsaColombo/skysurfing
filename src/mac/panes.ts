// The pages of System Settings, by the names people give them. The identifiers are the ones macOS 26 ships in
// /System/Library/ExtensionKit/Extensions.
const p = (id: string, fr: string, en: string, words = "") => ({ id, fr, en, words });
const privacy = (part: string) => `com.apple.settings.PrivacySecurity.extension?Privacy_${part}`;
export const PANES: Record<string, { id: string; fr: string; en: string; words: string }> = {
  wifi: p("com.apple.wifi-settings-extension", "Wi-Fi", "Wi-Fi", "wi fi"), bluetooth: p("com.apple.BluetoothSettings", "Bluetooth", "Bluetooth"),
  network: p("com.apple.Network-Settings.extension", "Réseau", "Network", "reseau pare-feu firewall"), vpn: p("com.apple.NetworkExtensionSettingsUI.NESettingsUIExtension", "VPN", "VPN"),
  battery: p("com.apple.Battery-Settings.extension", "Batterie", "Battery", "energie economie d'energie energy"), general: p("com.apple.systempreferences.GeneralSettings", "Général", "General"),
  accessibility: p("com.apple.Accessibility-Settings.extension", "Accessibilité", "Accessibility"), appearance: p("com.apple.Appearance-Settings.extension", "Apparence", "Appearance", "theme couleur"),
  control_center: p("com.apple.ControlCenter-Settings.extension", "Centre de contrôle", "Control Center", "barre des menus menu bar"), desktop: p("com.apple.Desktop-Settings.extension", "Bureau et Dock", "Desktop & Dock", "dock bureau"),
  displays: p("com.apple.Displays-Settings.extension", "Moniteurs", "Displays", "ecran ecrans moniteur resolution display night shift true tone"), wallpaper: p("com.apple.Wallpaper-Settings.extension", "Fond d'écran", "Wallpaper", "fond d'ecran"),
  siri: p("com.apple.Siri-Settings.extension", "Siri", "Siri"), spotlight: p("com.apple.Spotlight-Settings.extension", "Spotlight", "Spotlight", "recherche"),
  notifications: p("com.apple.Notifications-Settings.extension", "Notifications", "Notifications"), sound: p("com.apple.Sound-Settings.extension", "Son", "Sound", "audio micro"),
  focus: p("com.apple.Focus-Settings.extension", "Concentration", "Focus", "ne pas deranger do not disturb"), screen_time: p("com.apple.Screen-Time-Settings.extension", "Temps d'écran", "Screen Time", "temps d'ecran"),
  lock_screen: p("com.apple.Lock-Screen-Settings.extension", "Écran verrouillé", "Lock Screen", "verrouillage economiseur d'ecran"), privacy: p("com.apple.settings.PrivacySecurity.extension", "Confidentialité et sécurité", "Privacy & Security", "confidentialite securite autorisations permissions"),
  camera_access: p(privacy("Camera"), "Accès à la caméra", "Camera access"), microphone_access: p(privacy("Microphone"), "Accès au micro", "Microphone access"), screen_access: p(privacy("ScreenCapture"), "Enregistrement de l'écran", "Screen Recording"),
  automation_access: p(privacy("Automation"), "Automatisation", "Automation"), files_access: p(privacy("AllFiles"), "Accès complet au disque", "Full Disk Access"), location_access: p(privacy("LocationServices"), "Localisation", "Location Services"),
  touch_id: p("com.apple.Touch-ID-Settings.extension", "Touch ID et mot de passe", "Touch ID & Password", "empreinte mot de passe"), users: p("com.apple.Users-Groups-Settings.extension", "Utilisateurs et groupes", "Users & Groups", "comptes"),
  internet_accounts: p("com.apple.Internet-Accounts-Settings.extension", "Comptes Internet", "Internet Accounts"), apple_account: p("com.apple.systempreferences.AppleIDSettings", "Compte Apple", "Apple Account", "icloud apple id"),
  wallet: p("com.apple.WalletSettingsExtension", "Cartes et Apple Pay", "Wallet & Apple Pay"), keyboard: p("com.apple.Keyboard-Settings.extension", "Clavier", "Keyboard", "raccourcis dictee"),
  trackpad: p("com.apple.Trackpad-Settings.extension", "Trackpad", "Trackpad"), mouse: p("com.apple.Mouse-Settings.extension", "Souris", "Mouse"), printers: p("com.apple.Print-Scan-Settings.extension", "Imprimantes et scanners", "Printers & Scanners", "imprimante printer scanner"),
  updates: p("com.apple.Software-Update-Settings.extension", "Mise à jour de logiciels", "Software Update", "mise a jour mises a jour"), storage: p("com.apple.settings.Storage", "Stockage", "Storage", "espace disque"),
  about: p("com.apple.SystemProfiler.AboutExtension", "Informations", "About", "a propos"), airdrop: p("com.apple.AirDrop-Handoff-Settings.extension", "AirDrop et Handoff", "AirDrop & Handoff"),
  login_items: p("com.apple.LoginItems-Settings.extension", "Ouverture", "Login Items", "demarrage applications au demarrage startup"), language: p("com.apple.Localization-Settings.extension", "Langue et région", "Language & Region", "langue region"),
  date_time: p("com.apple.Date-Time-Settings.extension", "Date et heure", "Date & Time", "heure fuseau"), sharing: p("com.apple.Sharing-Settings.extension", "Partage", "Sharing"), time_machine: p("com.apple.Time-Machine-Settings.extension", "Time Machine", "Time Machine", "sauvegarde backup"),
  startup_disk: p("com.apple.Startup-Disk-Settings.extension", "Disque de démarrage", "Startup Disk"), game_center: p("com.apple.Game-Center-Settings.extension", "Game Center", "Game Center"), family: p("com.apple.Family-Settings.extension", "Famille", "Family"),
};
export const plainWords = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
export function paneFor(said: string) {
  const s = plainWords(said).replace(/^(?:le |la |les |l'|du |de la |des |de l'|de |d'|the )/, ""), all = Object.entries(PANES);
  return (all.find(([k, x]) => [k.replace(/_/g, " "), plainWords(x.fr), plainWords(x.en)].includes(s)) ?? all.find(([, x]) => s.length > 2 && x.words && ` ${x.words} `.includes(` ${s} `))
    ?? all.find(([, x]) => s.length > 3 && (plainWords(x.fr).startsWith(s) || plainWords(x.en).startsWith(s))))?.[1] ?? null;
}
