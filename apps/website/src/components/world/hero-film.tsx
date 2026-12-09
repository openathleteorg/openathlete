'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * The film over the hero's still: a silent loop of rides on the island.
 * Only fetched where it is worth its weight: a wide screen, motion allowed,
 * no data saving. Everywhere else the still stays.
 */
export function HeroFilm({
  sources,
}: {
  sources: { src: string; type: string }[];
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [wanted, setWanted] = useState(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const connection = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    if (
      window.matchMedia('(min-width: 768px)').matches &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      !connection?.saveData
    )
      setWanted(true);
  }, []);

  // Paused out of sight: the film costs nothing while the page is read
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void element.play().catch(() => {});
      else element.pause();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [wanted]);

  if (!wanted) return null;
  return (
    <video
      ref={video}
      className="ws-hero-film"
      data-playing={playing}
      muted
      loop
      playsInline
      autoPlay
      preload="auto"
      aria-hidden
      tabIndex={-1}
      onPlaying={() => setPlaying(true)}
    >
      {sources.map((source) => (
        <source key={source.src} src={source.src} type={source.type} />
      ))}
    </video>
  );
}
