export default function BiometricQualityNotes({ validation, expanded = false }) {
  if (!validation) return null;
  return <details className="pending-quality" open={expanded}>
    <summary>Quality notes</summary>
    {validation.notes?.length ? <ul>{validation.notes.map(note => <li key={note}>{note}</li>)}</ul> : <p>{validation.message}</p>}
  </details>;
}
