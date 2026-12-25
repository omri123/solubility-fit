const URL_ = 'https://gradient-scout.goatcounter.com/count?p=/solubility-fit/';

/** One image request per visit to the published page. No cookies, no script and nothing about the data. */
export function countPageView(host = location.hostname, automated = navigator.webdriver): boolean {
  if (host !== 'omri123.github.io' || automated) return false;
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.src = URL_;
  return true;
}
