import { PixelButton } from "./PixelButton";

export function ErrorPanel({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="panel panel--error" role="alert">
      <p className="panel__title">POINT OF ORDER</p>
      <p>{message}</p>
      <div className="row">
        {onRetry && <PixelButton onClick={onRetry}>TRY AGAIN</PixelButton>}
        <PixelButton variant="chip" to="/">
          HOME
        </PixelButton>
      </div>
    </div>
  );
}
