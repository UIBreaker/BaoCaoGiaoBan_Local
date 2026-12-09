const calendar = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
});

function todayInVietnam(now = new Date()) {
  const parts = calendar.formatToParts(now);
  const part = type => parts.find(item => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function shiftDate(date, days) {
  // Calendar dates have no machine timezone or daylight-saving offset.
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const yesterdayInVietnam = (now = new Date()) => shiftDate(todayInVietnam(now), -1);

module.exports = { todayInVietnam, yesterdayInVietnam, shiftDate };
