export default function UploadProgress({ label, value, max = 100, detail }) {
  return <div className="upload-progress">
    <div className="upload-progress-label"><strong>{label}</strong>{detail && <span>{detail}</span>}</div>
    <progress aria-label={label} aria-valuetext={detail} value={value} max={max}/>
  </div>;
}

export function PhotoUploadProgress({ progress, label, processing }) {
  if (progress === 100) return <div className="notice" role="status">{processing}</div>;
  return <UploadProgress label={label} value={progress ?? undefined} detail={progress == null ? undefined : `${progress}%`}/>;
}

export function CaptureUploadProgress({ job }) {
  if (!job || !['uploading', 'processing'].includes(job.state)) return null;
  const total = job.frameIds?.length || (job.mode === 'panorama' ? 3 : 1);
  const completed = Math.min(total, Object.values(job.uploaded || {}).filter(Boolean).length);
  const label = job.state === 'uploading' ? 'Uploading classroom photos' : 'Processing classroom photos';
  return <UploadProgress label={label} value={completed || undefined} max={total} detail={`${completed} of ${total} processed`}/>;
}
