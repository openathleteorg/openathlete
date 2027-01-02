/** The name a downloaded file gets: the activity's date and name */
export function fitFileName(activity: { name: string; startDate: Date }) {
  const name =
    activity.name
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'activity';
  return `${activity.startDate.toISOString().slice(0, 10)}-${name}.fit`;
}
