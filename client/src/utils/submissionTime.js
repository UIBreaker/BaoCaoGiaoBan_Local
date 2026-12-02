const timeOptions = { timeZone: 'Asia/Ho_Chi_Minh' };
const clock = new Intl.DateTimeFormat('vi-VN', {
  ...timeOptions, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});
const calendar = new Intl.DateTimeFormat('vi-VN', {
  ...timeOptions, day: '2-digit', month: '2-digit', year: 'numeric'
});

export function formatShiftDate(value) {
  if (!value) return '—';
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return date ? `${date[3]}/${date[2]}/${date[1]}` : value;
}

export function formatSubmissionTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : `${clock.format(date)} · ${calendar.format(date)}`;
}
