const assert = require('node:assert/strict');
const os = require('node:os');
const ciao = require('@homebridge/ciao');

const hostname = 'giaoban-ttytbinhlong.local';

async function startMdns(ip) {
  assert(Object.values(os.networkInterfaces()).flat().some(adapter => !adapter.internal && adapter.address === ip),
    'mDNS requires the selected physical LAN address.');
  const responder = ciao.getResponder({ interface: ip, advertiseIpv6: false });
  let timer;
  try {
    const service = responder.createService({
      name: 'Giao ban TTYT Binh Long', hostname: 'giaoban-ttytbinhlong',
      type: 'https', port: 443, restrictedAddresses: [ip], disabledIpv6: true,
      txt: { path: '/' }
    });
    let conflict;
    const failed = new Promise(resolve => {
      service.on('hostname-change', () => {
        conflict = new Error('Ten giaoban-ttytbinhlong.local dang duoc may khac su dung. Hay tat ban Giao ban trung ten.');
        resolve(conflict);
      });
    });
    await Promise.race([
      service.advertise(),
      failed.then(error => { throw error; }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Khong phat duoc mDNS sau 15 giay. Kiem tra UDP 5353.')), 15000);
      })
    ]);
    if (conflict) throw conflict;
    console.log(`mDNS ready: ${hostname} -> ${ip}`);
    return { failed, shutdown: () => responder.shutdown() };
  } catch (error) {
    await responder.shutdown();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { hostname, startMdns };
