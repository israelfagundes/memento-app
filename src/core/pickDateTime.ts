import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';

const pad = (n: number) => String(n).padStart(2, '0');

function openPicker(value: Date, mode: 'date' | 'time'): Promise<Date | null> {
  return new Promise((resolve) => {
    DateTimePickerAndroid.open({
      value,
      mode,
      is24Hour: true,
      onValueChange: (_e, d) => resolve(d),
      onDismiss: () => resolve(null),
    });
  });
}

/** Abre data e depois hora (a hora pode ser pulada). Devolve null se o usuário cancelar a data. */
export async function pickDateTime(ymd: string, time: string | null): Promise<{ date: string; time: string | null } | null> {
  const [y, m, d] = ymd.split('-').map(Number);
  const [hh, mm] = (time ?? '09:00').split(':').map(Number);
  const picked = await openPicker(new Date(y, m - 1, d, hh, mm), 'date');
  if (!picked) return null;
  const date = `${picked.getFullYear()}-${pad(picked.getMonth() + 1)}-${pad(picked.getDate())}`;
  const t = await openPicker(picked, 'time');
  return { date, time: t ? `${pad(t.getHours())}:${pad(t.getMinutes())}` : time };
}
