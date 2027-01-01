import { DestinationId } from '../types/afterthought';

/** A still photograph taken inside each 3D place. */
export function DestinationArt({ id }: { id: DestinationId }) {
  return (
    <img
      src={`${import.meta.env.BASE_URL}assets/real/cards/${id}.webp`}
      alt=""
      width={800}
      height={375}
      decoding="async"
      className="w-full h-full object-cover"
    />
  );
}
