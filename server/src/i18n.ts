// Telegram messages go out in the language the wallet linked with.
export type Lang = 'en' | 'es' | 'fil' | 'tr';
export const asLang = (v: unknown): Lang => (v === 'es' || v === 'fil' || v === 'tr' ? v : 'en');

type Entry = [es: string, fil: string, tr: string];
const IDX = { es: 0, fil: 1, tr: 2 } as const;

const DICT: Record<string, Entry> = {
  'View transaction': ['Ver transacción', 'Tingnan ang transaction', 'İşlemi gör'],
  'Receipt to share': ['Comprobante para compartir', 'Resibong maibabahagi', 'Paylaşılacak makbuz'],
  Deposit: ['Depósito', 'Deposito', 'Yatırma'],
  '{amount} vs the rate when you set it': ['{amount} frente al tipo cuando lo creaste', '{amount} kumpara sa palitan noong itinakda mo', 'kurduğun zamanki kura göre {amount}'],
  'Target hit': ['Objetivo alcanzado', 'Naabot ang target', 'Hedefe ulaşıldı'],
  'Deadline reached': ['Fecha límite alcanzada', 'Umabot na ang deadline', 'Son tarihe gelindi'],
  'Stop-loss hit': ['Stop-loss alcanzado', 'Naabot ang stop-loss', 'Zarar durdura ulaşıldı'],
  '{reason}, payout sent': ['{reason}, pago enviado', '{reason}, naipadala ang bayad', '{reason}, ödeme gönderildi'],
  ' (demo)': [' (demo)', ' (demo)', ' (demo)'],
  ' · month {n}': [' · mes {n}', ' · buwan {n}', ' · {n}. ay'],
  '{pair} at {rate}': ['{pair} a {rate}', '{pair} sa {rate}', '{pair} {rate}'],
  '{amount} to {to}': ['{amount} para {to}', '{amount} papunta sa {to}', '{amount} → {to}'],
  'Rate alert: {pair} hit {rate}': ['Alerta: {pair} llegó a {rate}', 'Rate alert: umabot ang {pair} sa {rate}', 'Kur bildirimi: {pair} {rate} oldu'],
  "That's at or above your {rate} target. Open RateSniper if you want to send now.": ['Está en o por encima de tu objetivo de {rate}. Abre RateSniper si quieres enviar ahora.', 'Nasa o lampas na ito sa target mong {rate}. Buksan ang RateSniper kung gusto mong magpadala ngayon.', 'Bu, {rate} hedefinde ya da üstünde. Şimdi göndermek istersen RateSniper\'ı aç.'],
  'Your family was paid': ['Tu familia recibió el pago', 'Nabayaran na ang pamilya mo', 'Ailene ödeme yapıldı'],
  "{amount} to {to}. This is Gaian's test system, so no real money moved.": ['{amount} para {to}. Es el sistema de pruebas de Gaian, así que no se movió dinero real.', '{amount} papunta sa {to}. Test system ito ng Gaian, kaya walang totoong perang gumalaw.', "{amount} → {to}. Bu, Gaian'ın test sistemi; gerçek para gönderilmedi."],
  'Someone asked to replace your passkey': ['Alguien pidió reemplazar tu passkey', 'May humiling na palitan ang passkey mo', 'Biri passkey\'ini değiştirmek istedi'],
  "It can be replaced in 24 hours. If it wasn't you, open your Profile in RateSniper and stop it.": ['Se podrá reemplazar en 24 horas. Si no fuiste tú, abre tu Perfil en RateSniper y detenlo.', 'Puwede na itong palitan pagkalipas ng 24 oras. Kung hindi ikaw iyon, buksan ang Profile mo sa RateSniper at ihinto ito.', "24 saat sonra değiştirilebilir. Sen değilsen RateSniper'da Profilini aç ve durdur."],
  'Snipe failed': ['El snipe falló', 'Pumalya ang snipe', 'Snipe başarısız'],
  "Gaian couldn't pay your family, so your deposit is coming back.": ['Gaian no pudo pagarle a tu familia, así que tu depósito vuelve a ti.', 'Hindi nabayaran ng Gaian ang pamilya mo, kaya ibinabalik na ang deposito mo.', 'Gaian ailene ödeme yapamadı, bu yüzden yatırdığın tutar geri geliyor.'],
  'Payout could not be sent': ['No se pudo enviar el pago', 'Hindi naipadala ang bayad', 'Ödeme gönderilemedi'],
  'Monthly plan is live': ['El plan mensual está activo', 'Live na ang monthly plan', 'Aylık plan aktif'],
  '{n} months of {amount} to {to}.': ['{n} meses de {amount} para {to}.', '{n} buwan ng {amount} papunta sa {to}.', '{to} için {n} ay boyunca {amount}.'],
  'Each month watches {pair} for {rate} for {days} days, then sends at the market rate.': ['Cada mes espera {days} días a que {pair} llegue a {rate} y luego envía al tipo del mercado.', 'Kada buwan, babantayan ang {pair} para sa {rate} nang {days} araw, tapos ipapadala sa market rate.', 'Her ay {pair} için {rate} kuru {days} gün izlenir, sonra piyasa kurundan gönderilir.'],
  'Monthly plan finished': ['Plan mensual terminado', 'Tapos na ang monthly plan', 'Aylık plan bitti'],
  'All {n} months have run.': ['Ya corrieron los {n} meses.', 'Natapos na ang lahat ng {n} buwan.', '{n} ayın hepsi tamamlandı.'],
  'Snipe is live': ['El snipe está activo', 'Live na ang snipe', 'Snipe aktif'],
  'Watching {pair} for {rate} or better.': ['Esperando a que {pair} llegue a {rate} o mejor.', 'Binabantayan ang {pair} para sa {rate} o mas maganda.', '{pair} için {rate} ya da daha iyisi izleniyor.'],
  'Now watching {pair} for {rate} or better.': ['Ahora esperando a que {pair} llegue a {rate} o mejor.', 'Binabantayan na ngayon ang {pair} para sa {rate} o mas maganda.', 'Artık {pair} için {rate} ya da daha iyisi izleniyor.'],
  'Alert updated': ['Alerta actualizada', 'Na-update ang alert', 'Bildirim güncellendi'],
  'Snipe updated': ['Snipe actualizado', 'Na-update ang snipe', 'Snipe güncellendi'],
  'send by {date} UTC': ['enviar antes del {date} UTC', 'ipadala bago ang {date} UTC', 'son gönderim {date} UTC'],
  'No deposit arrived, so this snipe was dropped': ["No llegó ningún depósito, así que se descartó este snipe","Walang dumating na deposito, kaya tinanggal ang snipe na ito","Para yatırılmadığı için bu snipe kaldırıldı"],
  'Alerts are off. Connect again from RateSniper any time.': ['Alertas desactivadas. Puedes volver a conectarlas desde RateSniper cuando quieras.', 'Naka-off na ang alerts. Puwede mo itong ikonekta ulit mula sa RateSniper kahit kailan.', "Bildirimler kapatıldı. İstediğin zaman RateSniper'dan yeniden bağlayabilirsin."],
  'stop-loss {rate}': ['stop-loss {rate}', 'stop-loss {rate}', 'zarar durdur {rate}'],
  'Nothing was sent. Your deposit is on its way back to your wallet.': ['No se envió nada. Tu depósito ya va de vuelta a tu billetera.', 'Walang naipadala. Pabalik na sa wallet mo ang deposito.', 'Hiçbir şey gönderilmedi. Yatırdığın tutar cüzdanına geri dönüyor.'],
  'Payout failed, deposit refunded': ['Falló el pago, depósito reembolsado', 'Pumalya ang bayad, na-refund ang deposito', 'Ödeme başarısız, yatırdığın tutar iade edildi'],
  'Snipe cancelled, deposit refunded': ['Snipe cancelado, depósito reembolsado', 'Kinansela ang snipe, na-refund ang deposito', 'Snipe iptal edildi, yatırdığın tutar iade edildi'],
  '{amount} XLM back in your wallet': ['{amount} XLM de vuelta en tu billetera', 'Nakabalik sa wallet mo ang {amount} XLM', '{amount} XLM cüzdanına döndü'],
  'Snipe dropped': ['Snipe descartado', 'Tinanggal ang snipe', 'Snipe kaldırıldı'],
  'Test alert': ['Alerta de prueba', 'Test alert', 'Test bildirimi'],
  "This is what a RateSniper alert looks like. You're all set.": ['Así se ve una alerta de RateSniper. Ya está todo listo.', 'Ganito ang itsura ng RateSniper alert. Handa ka na.', 'Bir RateSniper bildirimi böyle görünür. Her şey hazır.'],
  'Connected to wallet {wallet}. You\'ll get a message here when a snipe fires, is refunded or fails.\n\nSend /stop to turn alerts off.': ['Conectado a la billetera {wallet}. Recibirás un mensaje aquí cuando un snipe se dispare, se reembolse o falle.\n\nEnvía /stop para desactivar las alertas.', 'Konektado sa wallet {wallet}. Makakatanggap ka ng mensahe rito kapag na-trigger, na-refund o pumalya ang snipe.\n\nI-send ang /stop para i-off ang alerts.', '{wallet} cüzdanına bağlandı. Bir snipe tetiklendiğinde, iade edildiğinde ya da başarısız olduğunda burada mesaj alacaksın.\n\nBildirimleri kapatmak için /stop gönder.'],
};

export function tl(lang: Lang, text: string, vars?: Record<string, string | number>) {
  const out = lang === 'en' ? text : (DICT[text]?.[IDX[lang]] ?? text);
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : out;
}
