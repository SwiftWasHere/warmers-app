// ==========================================
// WARMERS APP - BLUETOOTH LOW ENERGY DRIVER
// Özel Isıtıcılı Tabanlık Kontrol Uygulaması
// ==========================================

const BLE_CONFIG = {
  // Lotus Lantern / ELK-BLEDOM Standart Servis & Karakteristik UUID'leri
  SERVICE_UUID: "0000fff0-0000-1000-8000-00805f9b34fb",
  WRITE_CHAR_UUID: "0000fff3-0000-1000-8000-00805f9b34fb",
  // Alternatif klon çipler için yedek servisler
  OPTIONAL_SERVICES: [
    "0000fff0-0000-1000-8000-00805f9b34fb",
    "0000ffd5-0000-1000-8000-00805f9b34fb",
    "0000fee7-0000-1000-8000-00805f9b34fb"
  ]
};

// Uygulama Durumu (State)
const state = {
  device: null,
  server: null,
  characteristic: null,
  isConnected: false,
  isPoweredOn: false,
  activeChannel: 'both', // 'both' (Senkron) | 'left' (Sol - R) | 'right' (Sağ - B)
  leftHeat: 0,   // Sol Tabanlık Isı Gücü: %0 - %100 (R Pini)
  rightHeat: 0,  // Sağ Tabanlık Isı Gücü: %0 - %100 (B Pini)
  demoMode: false,
  timerDurationMinutes: 0,
  timerRemainingSeconds: 0,
  timerEndTime: null,
  timerInterval: null,
  isSending: false,
  pendingCommand: null
};

// DOM Elemanları
const el = {
  btnConnect: document.getElementById('btnConnect'),
  connectLabel: document.getElementById('connectLabel'),
  demoBadge: document.getElementById('demoBadge'),
  welcomeModal: document.getElementById('welcomeModal'),
  welcomeBleSupported: document.getElementById('welcomeBleSupported'),
  welcomeBleUnsupported: document.getElementById('welcomeBleUnsupported'),
  btnModalConnect: document.getElementById('btnModalConnect'),
  btnModalDemo: document.getElementById('btnModalDemo'),
  disconnectAlert: document.getElementById('disconnectAlert'),
  toastNotification: document.getElementById('toastNotification'),
  deviceName: document.getElementById('deviceName'),
  powerSwitch: document.getElementById('powerSwitch'),
  btnChannelBoth: document.getElementById('btnChannelBoth'),
  btnChannelLeft: document.getElementById('btnChannelLeft'),
  btnChannelRight: document.getElementById('btnChannelRight'),
  channelBtns: document.querySelectorAll('.channel-btn'),
  pillLeft: document.getElementById('pillLeft'),
  pillRight: document.getElementById('pillRight'),
  pillLeftTemp: document.getElementById('pillLeftTemp'),
  pillRightTemp: document.getElementById('pillRightTemp'),
  syncBadge: document.getElementById('syncBadge'),
  dialProgress: document.getElementById('dialProgress'),
  dialGlow: document.getElementById('dialGlow'),
  powerPercent: document.getElementById('powerPercent'),
  tempEstimate: document.getElementById('tempEstimate'),
  modeBadge: document.getElementById('modeBadge'),
  dialSvg: document.getElementById('dialSvg'),
  dialKnob: document.getElementById('dialKnob'),
  knobGlow: document.getElementById('knobGlow'),
  knobCenter: document.getElementById('knobCenter'),
  knobGroup: document.getElementById('knobGroup'),
  btnStepDown: document.getElementById('btnStepDown'),
  btnStepUp: document.getElementById('btnStepUp'),
  presetCards: document.querySelectorAll('.preset-card'),
  timerChips: document.querySelectorAll('.timer-chips .chip'),
  chipCustom: document.getElementById('chipCustom'),
  customTimerInput: document.getElementById('customTimerInput'),
  btnStartCustomTimer: document.getElementById('btnStartCustomTimer'),
  timerCountdown: document.getElementById('timerCountdown'),
  consoleSection: document.getElementById('consoleSection'),
  toggleConsoleBtn: document.getElementById('toggleConsoleBtn'),
  consoleBody: document.getElementById('consoleBody'),
  consoleArrow: document.getElementById('consoleArrow'),
  demoModeCheckbox: document.getElementById('demoModeCheckbox'),
  clearLogBtn: document.getElementById('clearLogBtn'),
  logOutput: document.getElementById('logOutput'),
  dialContainer: document.querySelector('.dial-container')
};

// 240 Derece Yay Geometrisi Sabitleri
const CX = 150;
const CY = 150;
const RADIUS = 105;
const START_ANGLE = 150; // Derece (Sol alt = %0)
const SWEEP_ANGLE = 240; // Derece (Toplam açılım = %100)
const ARC_LENGTH = 2 * Math.PI * RADIUS * (SWEEP_ANGLE / 360); // 439.823 px

// Toast Bildirim Yardımcısı (Sade, geçici bildirim)
let toastTimeout = null;
function showToast(message, durationMs = 3500) {
  if (!el.toastNotification) return;
  el.toastNotification.textContent = message;
  el.toastNotification.classList.remove('hidden');

  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => {
    if (el.toastNotification) {
      el.toastNotification.classList.add('hidden');
    }
  }, durationMs);
}

// Log Yardımcısı
function log(msg, type = 'info') {
  if (!el.logOutput) return;
  const line = document.createElement('div');
  line.className = `log-line ${type}`;
  const time = new Date().toLocaleTimeString('tr-TR', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  line.textContent = `[${time}] ${msg}`;
  el.logOutput.appendChild(line);
  el.logOutput.scrollTop = el.logOutput.scrollHeight;
}

// ==========================================
// KARŞILAMA KARTI & DEMO YÖNETİMİ
// ==========================================

function showWelcomeModal(show = true) {
  if (!el.welcomeModal) return;
  if (show) {
    if (navigator.bluetooth) {
      if (el.welcomeBleSupported) el.welcomeBleSupported.classList.remove('hidden');
      if (el.welcomeBleUnsupported) el.welcomeBleUnsupported.classList.add('hidden');
    } else {
      if (el.welcomeBleSupported) el.welcomeBleSupported.classList.add('hidden');
      if (el.welcomeBleUnsupported) el.welcomeBleUnsupported.classList.remove('hidden');
    }
    el.welcomeModal.classList.remove('hidden');
  } else {
    el.welcomeModal.classList.add('hidden');
  }
}

function startDemoMode() {
  showWelcomeModal(false);
  state.demoMode = true;
  simulateConnect();
}

function exitDemoMode() {
  state.demoMode = false;
  state.isConnected = false;
  state.isPoweredOn = false;
  if (el.demoBadge) el.demoBadge.classList.add('hidden');
  if (el.demoModeCheckbox) el.demoModeCheckbox.checked = false;
  updateConnectionUI(false);
  setDisconnectedDialUI();
}

// ==========================================
// BLUETOOTH İLETİŞİM FONKSİYONLARI (GATT)
// ==========================================

async function connectBLE() {
  if (state.isConnected && !state.demoMode) {
    disconnectBLE();
    return;
  }

  // Demo modundaysak demodan çıkıp gerçek bağlantı diyaloğuna geç
  if (state.demoMode) {
    exitDemoMode();
  }

  // Web Bluetooth API Desteği Kontrolü
  if (!navigator.bluetooth) {
    log("Web Bluetooth bu tarayıcıda desteklenmiyor!", "error");
    showToast("Web Bluetooth desteklenmiyor. Android'de Chrome, iPhone'da Bluefy kullanın.", 5000);
    showWelcomeModal(true);
    return;
  }

  try {
    log("Bluetooth cihaz araması başlatılıyor...", "info");
    el.connectLabel.textContent = "Aranıyor...";

    // Cihaz Seçim Diyaloğu
    state.device = await navigator.bluetooth.requestDevice({
      filters: [
        { namePrefix: 'BLEDOM' },
        { namePrefix: 'ELK' },
        { namePrefix: 'duoCo' },
        { namePrefix: 'LED' }
      ],
      optionalServices: BLE_CONFIG.OPTIONAL_SERVICES
    }).catch(async (err) => {
      // Eğer isim filtresiyle bulamazsa tüm cihazları listele
      log("Filtreli arama iptal edildi, tüm BLE cihazlar taranıyor...", "warn");
      return await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: BLE_CONFIG.OPTIONAL_SERVICES
      });
    });

    log(`Cihaz seçildi: ${state.device.name || "BLEDOM"}`, "info");
    state.device.addEventListener('gattserverdisconnected', onDisconnected);

    log("GATT sunucusuna bağlanılıyor...", "info");
    state.server = await state.device.gatt.connect();

    log("Isıtıcı kontrol servisi (0xFFF0) alınıyor...", "info");
    const service = await state.server.getPrimaryService(BLE_CONFIG.SERVICE_UUID);

    log("Yazma karakteristiği (0xFFF3) bulunuyor...", "info");
    state.characteristic = await service.getCharacteristic(BLE_CONFIG.WRITE_CHAR_UUID);

    // Başarılı Bağlantı: Kart kapansın
    state.isConnected = true;
    state.demoMode = false;
    if (el.demoBadge) el.demoBadge.classList.add('hidden');
    showWelcomeModal(false);
    updateConnectionUI(true, "Warmers Tabanlık");
    log("Bağlantı kuruldu! Başlatma komutları gönderiliyor...", "tx");

    // Master parlaklığı %100'e getir (PWM kontrolünü doğrudan RGB kanallarından yapacağız)
    await sendRawCommand([0x7e, 0x00, 0x01, 0x64, 0x00, 0x00, 0x00, 0x00, 0xef]);
    // Bağlantıda iki tabanlığı Turbo (%100) olarak başlat.
    state.leftHeat = 100;
    state.rightHeat = 100;
    await setPowerState(true);

  } catch (error) {
    log(`Bağlantı hatası: ${error.message}`, "error");
    updateConnectionUI(false);
    setDisconnectedDialUI();
    // Bağlantı iptal edildiyse veya hata alındıysa karşılama kartı geri gelsin
    showWelcomeModal(true);
  }
}

function disconnectBLE() {
  if (state.device && state.device.gatt.connected) {
    state.device.gatt.disconnect();
  }
  onDisconnected();
}

function onDisconnected() {
  state.isConnected = false;
  state.isPoweredOn = false;
  state.characteristic = null;
  state.server = null;
  state.demoMode = false;
  releaseWakeLock();
  if (el.demoBadge) el.demoBadge.classList.add('hidden');
  log("Bluetooth bağlantısı kesildi.", "warn");
  updateConnectionUI(false);
  setDisconnectedDialUI();
  showWelcomeModal(true);
}

// Bağlantı koptuğunda kadranı "BAĞLANTI YOK" durumuna getirir
function setDisconnectedDialUI() {
  el.modeBadge.textContent = "BAĞLANTI YOK";
  document.documentElement.style.setProperty('--current-heat-color', 'var(--heat-off)');
  el.dialProgress.style.strokeDashoffset = ARC_LENGTH;
  updateKnobPosition(0);
  el.presetCards.forEach(card => card.classList.remove('active'));
}

function updateConnectionUI(connected, name = null) {
  if (connected) {
    el.btnConnect.classList.add('connected');
    el.connectLabel.textContent = "Bağlı";
    el.deviceName.textContent = `📶 ${name || "Warmers Tabanlık"}`;
    el.powerSwitch.disabled = false;
    if (el.disconnectAlert) {
      el.disconnectAlert.classList.add('hidden');
    }
  } else {
    el.btnConnect.classList.remove('connected');
    el.connectLabel.textContent = "Bağlan";
    el.deviceName.textContent = name || "Tabanlık bağlı değil";
    el.powerSwitch.disabled = true;
    el.powerSwitch.checked = false;
    if (el.disconnectAlert) {
      el.disconnectAlert.classList.remove('hidden');
    }
  }
}

// ==========================================
// HEX PROTOKOL VE KOMUT GÖNDERİMİ
// ==========================================

// GATT Komut Gönderme (Throttling / Queue Mantığı ile)
async function sendRawCommand(hexArray) {
  if (state.demoMode) {
    const hexStr = hexArray.map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
    log(`[DEMO TX]: ${hexStr}`, "tx");
    return;
  }

  if (!state.characteristic) return;

  const buffer = new Uint8Array(hexArray);
  const hexStr = Array.from(buffer).map(b => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');

  try {
    if (state.characteristic.writeValueWithoutResponse) {
      await state.characteristic.writeValueWithoutResponse(buffer);
    } else {
      await state.characteristic.writeValue(buffer);
    }
    log(`TX: ${hexStr}`, "tx");
  } catch (err) {
    log(`Komut gönderme hatası: ${err.message}`, "error");
  }
}

// ==========================================
// ÇİFT TABANLIK & HEX KOMUT GÖNDERİMİ
// R = Sol Ayak | G = Boşta | B = Sağ Ayak
// ==========================================

// BLEDOM Güç Aç / Kapat
async function setPowerState(on) {
  state.isPoweredOn = on;
  el.powerSwitch.checked = on;

  if (on) {
    log("Güç AÇILIYOR...", "info");
    // Power ON Komutu: 7E 00 04 F0 00 01 FF 00 EF
    await sendRawCommand([0x7e, 0x00, 0x04, 0xf0, 0x00, 0x01, 0xff, 0x00, 0xef]);
    // Master parlaklığı %100 yap
    await sendRawCommand([0x7e, 0x00, 0x01, 0x64, 0x00, 0x00, 0x00, 0x00, 0xef]);
    
    // Eğer her iki ayak da 0 ise varsayılan %30 ile başlat
    if (state.leftHeat === 0 && state.rightHeat === 0) {
      state.leftHeat = 30;
      state.rightHeat = 30;
    }
    updateDialVisuals(getActiveHeat());
    updatePillDisplays();
    sendDualHeatCommand();
  } else {
    log("Güç KAPATILIYOR...", "info");
    // Power OFF Komutu: 7E 00 04 00 00 00 FF 00 EF
    await sendRawCommand([0x7e, 0x00, 0x04, 0x00, 0x00, 0x00, 0xff, 0x00, 0xef]);
    // Akımı tamamen kes (RGB = 0)
    await sendRawCommand([0x7e, 0x00, 0x05, 0x03, 0x00, 0x00, 0x00, 0x00, 0xef]);
  }
}

// Sol (R) ve Sağ (B) Tabanlık Bağımsız Isı Gönderimi
let dualThrottleTimeout = null;
function sendDualHeatCommand() {
  if (dualThrottleTimeout) clearTimeout(dualThrottleTimeout);

  dualThrottleTimeout = setTimeout(async () => {
    // Sol Ayak = Red Pini (0 - 255 PWM duty-cycle)
    const redByte = Math.round((state.leftHeat / 100) * 255);
    // Yeşil Pin = Boşta (0)
    const greenByte = 0x00;
    // Sağ Ayak = Blue Pini (0 - 255 PWM duty-cycle)
    const blueByte = Math.round((state.rightHeat / 100) * 255);

    // BLEDOM RGB Renk Komutu: 7E 00 05 03 [R] [G] [B] 00 EF
    await sendRawCommand([0x7e, 0x00, 0x05, 0x03, redByte, greenByte, blueByte, 0x00, 0xef]);
    log(`Dual PWM ➔ Sol (R): %${state.leftHeat} [0x${redByte.toString(16).padStart(2, '0').toUpperCase()}] | Sağ (B): %${state.rightHeat} [0x${blueByte.toString(16).padStart(2, '0').toUpperCase()}]`, "tx");
  }, 40);
}

// Aktif kanalın ısı seviyesini döndürür
function getActiveHeat() {
  if (state.activeChannel === 'left') return state.leftHeat;
  if (state.activeChannel === 'right') return state.rightHeat;
  return state.leftHeat || state.rightHeat || 0;
}

// ==========================================
// ARAYÜZ VE ISIL KADRAN YÖNETİMİ
// ==========================================

function updateKnobPosition(percent) {
  const angleDeg = START_ANGLE + (percent / 100) * SWEEP_ANGLE;
  const angleRad = (angleDeg * Math.PI) / 180;
  
  const x = CX + RADIUS * Math.cos(angleRad);
  const y = CY + RADIUS * Math.sin(angleRad);
  
  el.dialKnob.setAttribute('cx', x.toFixed(2));
  el.dialKnob.setAttribute('cy', y.toFixed(2));
  el.knobGlow.setAttribute('cx', x.toFixed(2));
  el.knobGlow.setAttribute('cy', y.toFixed(2));
  el.knobCenter.setAttribute('cx', x.toFixed(2));
  el.knobCenter.setAttribute('cy', y.toFixed(2));
}

// Kadran Görsellerini Güncelle
function updateDialVisuals(percent) {
  percent = Math.max(0, Math.min(100, Math.round(percent)));

  // Değerleri Güncelle
  el.powerPercent.textContent = percent;

  // Tahmini Sıcaklık (Ortam 20°C, Maksimum 40°C)
  const estimatedTemp = Math.round(20 + (percent * 0.20));
  el.tempEstimate.textContent = estimatedTemp;

  // 240 Derecelik Termostat Yayı İlerlemesi
  const offset = ARC_LENGTH * (1 - (percent / 100));
  el.dialProgress.style.strokeDashoffset = offset;

  // Sürüklenebilir Topun (Knob) Konumu
  updateKnobPosition(percent);

  // Isı Seviyesine Göre Renk ve Mod
  let modeName = "KAPALI";
  let heatColor = "var(--heat-off)";

  if (percent === 0) {
    modeName = "KAPALI";
    heatColor = "var(--heat-off)";
  } else if (percent <= 35) {
    modeName = "ECO • ILIK";
    heatColor = "var(--heat-eco)";
  } else if (percent <= 65) {
    modeName = "KONFOR";
    heatColor = "var(--heat-mid)";
  } else if (percent <= 85) {
    modeName = "SICAK";
    heatColor = "var(--heat-high)";
  } else {
    modeName = "TURBO • MAKS";
    heatColor = "var(--heat-turbo)";
  }

  // Mod Rozetine Kanal Bilgisini Ekle
  const channelPrefix = state.activeChannel === 'left' ? 'SOL: ' : state.activeChannel === 'right' ? 'SAĞ: ' : '';
  el.modeBadge.textContent = channelPrefix + modeName;
  document.documentElement.style.setProperty('--current-heat-color', heatColor);

  // Preset Butonlarının Aktiflik Durumu
  el.presetCards.forEach(card => {
    const cardLevel = parseInt(card.dataset.level, 10);
    if (cardLevel === percent) {
      card.classList.add('active');
    } else {
      card.classList.remove('active');
    }
  });
}

// Canlı Çift Tabanlık Kartlarını Güncelle
function updatePillDisplays() {
  const leftTemp = Math.round(20 + state.leftHeat * 0.20);
  const rightTemp = Math.round(20 + state.rightHeat * 0.20);

  el.pillLeftTemp.textContent = `%${state.leftHeat} • ~${leftTemp}°C`;
  el.pillRightTemp.textContent = `%${state.rightHeat} • ~${rightTemp}°C`;
}

// Kanal Değiştirme (Çift / Sol / Sağ)
function setActiveChannel(channel) {
  state.activeChannel = channel;

  // Tab Butonlarını Güncelle
  el.channelBtns.forEach(btn => {
    btn.classList.toggle('active', btn.dataset.channel === channel);
  });

  // Kartları ve Senkron İkonunu Güncelle
  if (channel === 'both') {
    el.pillLeft.classList.add('active');
    el.pillRight.classList.add('active');
    el.syncBadge.classList.add('active');
  } else if (channel === 'left') {
    el.pillLeft.classList.add('active');
    el.pillRight.classList.remove('active');
    el.syncBadge.classList.remove('active');
  } else if (channel === 'right') {
    el.pillLeft.classList.remove('active');
    el.pillRight.classList.add('active');
    el.syncBadge.classList.remove('active');
  }

  // Kadranı seçilen kanalın sıcaklığına getir
  const currentHeat = getActiveHeat();
  updateDialVisuals(currentHeat);
  log(`Kanal seçildi: ${channel === 'both' ? 'Çift Tabanlık (Senkron)' : channel === 'left' ? 'Sol Ayak (L)' : 'Sağ Ayak (R)'}`, "info");
}

function setHeatLevel(percent, sendCommand = true) {
  percent = Math.max(0, Math.min(100, Math.round(percent)));

  // Güç %0 ise şalteri de senkronize et
  if (percent > 0 && !state.isPoweredOn) {
    setPowerState(true);
  }

  // Seçili kanala göre state'i güncelle
  if (state.activeChannel === 'both') {
    state.leftHeat = percent;
    state.rightHeat = percent;
  } else if (state.activeChannel === 'left') {
    state.leftHeat = percent;
  } else if (state.activeChannel === 'right') {
    state.rightHeat = percent;
  }

  // Arayüzü güncelle
  updateDialVisuals(percent);
  updatePillDisplays();

  // Titreşim
  if (window.navigator && window.navigator.vibrate && sendCommand) {
    window.navigator.vibrate(8);
  }

  // Cihaza Komut Gönder
  if (sendCommand && (state.isConnected || state.demoMode)) {
    sendDualHeatCommand();
  }
}

// ==========================================
// SEZGİSEL TOP (KNOB) SÜRÜKLEME VE DOKUNMATİK
// ==========================================

let isDragging = false;

function calculateAngleAndSetHeat(clientX, clientY) {
  const rect = el.dialSvg.getBoundingClientRect();
  // SVG içi 300x300 normalize koordinatlar
  const svgX = ((clientX - rect.left) / rect.width) * 300;
  const svgY = ((clientY - rect.top) / rect.height) * 300;

  const deltaX = svgX - CX;
  const deltaY = svgY - CY;

  // Merkezden açı hesabı (0 - 360 derece)
  let angleDeg = Math.atan2(deltaY, deltaX) * (180 / Math.PI);
  if (angleDeg < 0) angleDeg += 360;

  // Yayımız 150° (sol alt) den başlayıp 30° (sağ alt) de biter (Toplam 240°)
  let relativeAngle;
  if (angleDeg >= 150) {
    relativeAngle = angleDeg - 150; // 0° ile 210° arası (sol alttan tepeye ve sağa)
  } else {
    relativeAngle = angleDeg + 210; // 210° ile 240° arası (sağ üstten sağ alta)
  }

  // Alt kısımdaki boşluk (Dead-Zone: 30° ile 150° arasındaki 120 derecelik alt aralık)
  if (relativeAngle > 240) {
    // Parmağın en yakın olduğu uca kilitle (sıçramayı kesinlikle önler)
    if (relativeAngle < 300) {
      relativeAngle = 240; // %100 ucu
    } else {
      relativeAngle = 0;   // %0 ucu
    }
  }

  // 0 - 240 dereceyi doğrudan 0 - 100% aralığına ölçekle
  const percent = Math.round((relativeAngle / 240) * 100);
  setHeatLevel(percent);
}

// Mouse Eventleri
el.dialSvg.addEventListener('mousedown', (e) => {
  if (!state.isConnected && !state.demoMode) return;
  isDragging = true;
  el.knobGroup.classList.add('dragging');
  calculateAngleAndSetHeat(e.clientX, e.clientY);
});

window.addEventListener('mousemove', (e) => {
  if (!isDragging) return;
  calculateAngleAndSetHeat(e.clientX, e.clientY);
});

window.addEventListener('mouseup', () => {
  if (isDragging) {
    isDragging = false;
    el.knobGroup.classList.remove('dragging');
  }
});

// Mobil Dokunmatik Eventler
el.dialSvg.addEventListener('touchstart', (e) => {
  if (!state.isConnected && !state.demoMode) return;
  if (e.touches && e.touches[0]) {
    isDragging = true;
    el.knobGroup.classList.add('dragging');
    calculateAngleAndSetHeat(e.touches[0].clientX, e.touches[0].clientY);
  }
}, { passive: false });

window.addEventListener('touchmove', (e) => {
  if (!isDragging) return;
  if (e.touches && e.touches[0]) {
    e.preventDefault(); // Sayfa kaymasını engelle
    calculateAngleAndSetHeat(e.touches[0].clientX, e.touches[0].clientY);
  }
}, { passive: false });

window.addEventListener('touchend', () => {
  if (isDragging) {
    isDragging = false;
    el.knobGroup.classList.remove('dragging');
  }
});

// ==========================================
// HASSAS ARTIRMA / AZALTMA BUTONLARI (+ / -)
// ==========================================

el.btnStepDown.addEventListener('click', () => {
  if (!state.isConnected && !state.demoMode) {
    showToast("Önce 'Bağlan' butonuna dokunarak tabanlığı bağlayın.");
    return;
  }
  const current = getActiveHeat();
  setHeatLevel(Math.max(0, current - 5));
});

el.btnStepUp.addEventListener('click', () => {
  if (!state.isConnected && !state.demoMode) {
    showToast("Önce 'Bağlan' butonuna dokunarak tabanlığı bağlayın.");
    return;
  }
  const current = getActiveHeat();
  setHeatLevel(Math.min(100, current + 5));
});

// ==========================================
// ÇİFT TABANLIK KANAL ETKİLEŞİMİ (SOL / SAĞ)
// ==========================================

if (el.btnChannelBoth) el.btnChannelBoth.addEventListener('click', () => setActiveChannel('both'));
if (el.btnChannelLeft) el.btnChannelLeft.addEventListener('click', () => setActiveChannel('left'));
if (el.btnChannelRight) el.btnChannelRight.addEventListener('click', () => setActiveChannel('right'));

if (el.pillLeft) el.pillLeft.addEventListener('click', () => setActiveChannel('left'));
if (el.pillRight) el.pillRight.addEventListener('click', () => setActiveChannel('right'));

if (el.syncBadge) {
  el.syncBadge.addEventListener('click', () => {
    // Senkronizasyon butonu: her iki ayağı eşitler ve senkron moda alır
    const current = getActiveHeat() || 30;
    state.leftHeat = current;
    state.rightHeat = current;
    setActiveChannel('both');
    setHeatLevel(current);
  });
}

// ==========================================
// EKRAN AÇIK TUTMA (SCREEN WAKE LOCK API)
// ==========================================

let wakeLock = null;

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) return;
  try {
    if (!wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
      log("Ekran açık tutma (Wake Lock) aktif.", "info");
    }
  } catch (_) {
    // Desteklenmiyorsa veya izin verilmediyse sessizce geç
    wakeLock = null;
  }
}

async function releaseWakeLock() {
  if (wakeLock) {
    try {
      await wakeLock.release();
    } catch (_) {
      // sessizce geç
    }
    wakeLock = null;
  }
}

// Sekme tekrar ön plana geldiğinde Wake Lock'u yenile ve süreyi denetle
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.timerEndTime) {
    if (Date.now() >= state.timerEndTime) {
      onTimerFinished();
    } else {
      requestWakeLock();
      const remainingSec = Math.max(0, Math.ceil((state.timerEndTime - Date.now()) / 1000));
      updateTimerDisplayWithSeconds(remainingSec);
    }
  }
});

// ==========================================
// ZAMANLAYICI (TIMER) MANTIĞI
// ==========================================

function formatTimeHHMMSS(totalSeconds) {
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function updateTimerDisplayWithSeconds(totalSeconds) {
  if (!el.timerCountdown) return;
  el.timerCountdown.textContent = formatTimeHHMMSS(totalSeconds);
}

function onTimerFinished() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  state.timerEndTime = null;
  state.timerRemainingSeconds = 0;
  releaseWakeLock();

  log("Zamanlayıcı süresi doldu! Güvenlik için ısıtıcı kapatılıyor.", "warn");
  setHeatLevel(0);
  setPowerState(false);
  if (el.timerCountdown) el.timerCountdown.textContent = "BİTTİ";

  // Titreşimli uyarı
  if (window.navigator && window.navigator.vibrate) {
    window.navigator.vibrate([200, 100, 200, 100, 400]);
  }
  showToast("Otomatik kapanma süresi bitti, ısıtıcı kapatıldı.");
}

function startTimer(minutes) {
  state.timerDurationMinutes = minutes;
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }

  if (minutes <= 0) {
    state.timerEndTime = null;
    state.timerRemainingSeconds = 0;
    releaseWakeLock();
    if (el.timerCountdown) el.timerCountdown.textContent = "KAPALI";
    return;
  }

  // Bitiş zamanını Date.now() ile belirle
  const durationMs = minutes * 60 * 1000;
  state.timerEndTime = Date.now() + durationMs;
  requestWakeLock();

  const initialSec = minutes * 60;
  state.timerRemainingSeconds = initialSec;
  updateTimerDisplayWithSeconds(initialSec);

  log(`Zamanlayıcı başlatıldı: ${minutes} dakika sonra otomatik kapanacak.`, "info");

  state.timerInterval = setInterval(() => {
    const remainingMs = state.timerEndTime - Date.now();
    const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
    state.timerRemainingSeconds = remainingSec;

    updateTimerDisplayWithSeconds(remainingSec);

    if (remainingSec <= 0) {
      onTimerFinished();
    }
  }, 1000);
}

// Timer Butonları
el.timerChips.forEach(chip => {
  chip.addEventListener('click', () => {
    el.timerChips.forEach(c => c.classList.remove('active'));
    chip.classList.add('active');

    if (chip.dataset.minutes === 'custom') {
      if (el.customTimerInput) {
        el.customTimerInput.focus();
      }
      return;
    }

    const minutes = parseInt(chip.dataset.minutes, 10);
    startTimer(minutes);
  });
});

// Özel Dakika Girişi ve Başlat Butonu
if (el.btnStartCustomTimer) {
  el.btnStartCustomTimer.addEventListener('click', () => {
    let rawVal = el.customTimerInput ? el.customTimerInput.value.trim() : '';
    let minutes = parseInt(rawVal, 10);
    if (isNaN(minutes)) {
      minutes = 120; // Min 1, max 720, örnek: 120
      if (el.customTimerInput) el.customTimerInput.value = '120';
    }
    if (minutes < 1) minutes = 1;
    if (minutes > 720) minutes = 720;
    if (el.customTimerInput) el.customTimerInput.value = minutes;

    el.timerChips.forEach(c => c.classList.remove('active'));
    if (el.chipCustom) el.chipCustom.classList.add('active');

    startTimer(minutes);
    showToast(`Zamanlayıcı ${minutes} dakikaya ayarlandı.`);
  });
}

if (el.customTimerInput) {
  el.customTimerInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (el.btnStartCustomTimer) el.btnStartCustomTimer.click();
    }
  });
}

// ==========================================
// PRESET & GÜÇ BUTONLARI
// ==========================================

el.presetCards.forEach(card => {
  card.addEventListener('click', () => {
    if (!state.isConnected && !state.demoMode) {
      showToast("Önce 'Bağlan' butonuna dokunarak tabanlığı bağlayın.");
      return;
    }
    const level = parseInt(card.dataset.level, 10);
    setHeatLevel(level);
  });
});

el.powerSwitch.addEventListener('change', (e) => {
  const isChecked = e.target.checked;
  setPowerState(isChecked);
  if (!isChecked) {
    setHeatLevel(0);
  } else if (getActiveHeat() === 0) {
    setHeatLevel(30);
  }
});

// ==========================================
// DEMO MODU & TEST
// ==========================================

function simulateConnect() {
  log("Demo Modu: Sanal cihaza bağlanılıyor...", "info");
  state.isConnected = true;
  state.demoMode = true;
  if (el.demoBadge) el.demoBadge.classList.remove('hidden');
  if (el.demoModeCheckbox) el.demoModeCheckbox.checked = true;

  // Demo sırasında sağ üstteki buton "Bağlan" kalsın
  el.btnConnect.classList.remove('connected');
  el.connectLabel.textContent = "Bağlan";
  el.deviceName.textContent = "Warmers Tabanlık (Demo)";
  el.powerSwitch.disabled = false;
  if (el.disconnectAlert) el.disconnectAlert.classList.add('hidden');

  setPowerState(true);
  state.leftHeat = 40;
  state.rightHeat = 40;
  updateDialVisuals(40);
  updatePillDisplays();
  log("Demo Modu hazır! Çift tabanlık bağımsız ayarını test edebilirsiniz.", "tx");
}

el.demoModeCheckbox.addEventListener('change', (e) => {
  if (e.target.checked) {
    startDemoMode();
  } else {
    exitDemoMode();
    showWelcomeModal(true);
  }
});

// Konsolu Göster / Gizle
el.toggleConsoleBtn.addEventListener('click', () => {
  const isHidden = el.consoleBody.classList.toggle('hidden');
  el.consoleArrow.textContent = isHidden ? "▼" : "▲";
});

el.clearLogBtn.addEventListener('click', () => {
  el.logOutput.innerHTML = '';
});

// Buton Bağlama
el.btnConnect.addEventListener('click', connectBLE);
if (el.btnModalConnect) el.btnModalConnect.addEventListener('click', connectBLE);
if (el.btnModalDemo) el.btnModalDemo.addEventListener('click', startDemoMode);

// Başlangıç Durumu
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('debug') === '1' && el.consoleSection) {
  el.consoleSection.classList.remove('hidden');
}

setActiveChannel('both');
setHeatLevel(0, false);
showWelcomeModal(true);
log("Warmers App yüklendi. Bluetooth cihazı hazır.", "info");

// PWA Service Worker Kaydı
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./service-worker.js')
      .then(() => log("PWA Çevrimdışı modu aktif.", "info"))
      .catch((e) => console.log("SW error", e));
  });
}

