import { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';

export function ProductImage({ src, name, large = false }: { src: string | null; name: string; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  const localPhoto = src && /^\/images\/platos\/(?:[\w-]|%[\da-f]{2})+\.(?:jpe?g|png|webp)$/i.test(src);
  const safeSource = src && !failed && (localPhoto || /^\/api\/media\/[a-f0-9-]{36}\.webp$/i.test(src) || /^https?:\/\//i.test(src)) ? src : null;
  return <div className={'product-image' + (large ? ' product-image-large' : '')}>
    <img src={safeSource || '/images/menu-placeholder.svg'} alt={safeSource ? name : `Ilustración de referencia: fotografía de ${name} pendiente`} loading="lazy" onError={() => setFailed(true)} />
    {!safeSource && <span className="photo-note"><Camera size={13} aria-hidden="true" /> Fotografía por incorporar</span>}
  </div>;
}
