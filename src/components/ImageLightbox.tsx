import React, { useEffect } from "react";
import { X } from "lucide-react";

interface ImageLightboxProps {
  image: { src: string; title: string } | null;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({ image, onClose }) => {
  useEffect(() => {
    if (!image) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [image, onClose]);

  if (!image) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-6"
    >
      <button
        onClick={onClose}
        className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition"
      >
        <X className="w-5 h-5" />
      </button>
      <div onClick={(e) => e.stopPropagation()} className="max-w-[90vw] max-h-[88vh] flex flex-col items-center">
        <img
          src={image.src}
          alt={image.title}
          className="max-w-full max-h-[82vh] rounded-xl shadow-2xl object-contain"
        />
        <div className="mt-2.5 text-xs text-zinc-300">{image.title}</div>
      </div>
    </div>
  );
};
