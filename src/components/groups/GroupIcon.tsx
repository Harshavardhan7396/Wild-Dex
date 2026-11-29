import React from 'react';
import {
  Bird,
  Bug,
  Camera,
  Compass,
  Fish,
  Flower2,
  Leaf,
  Mountain,
  PawPrint,
  Sprout,
  TreePine,
  Turtle,
  Waves,
  Wheat,
} from 'lucide-react';

interface GroupIconProps {
  icon?: string | null;
  className?: string;
}

const MushroomIcon: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M5 13a7 7 0 0 1 14 0H5Z" />
    <path d="M10 13v5a2 2 0 0 0 4 0v-5" />
    <path d="M9 8.5h.01" />
    <path d="M14.5 9.5h.01" />
  </svg>
);

export const GroupIcon: React.FC<GroupIconProps> = ({
  icon,
  className = 'w-6 h-6',
}) => {
  const key = (icon || '').trim().toLowerCase();

  switch (key) {
    case 'bird':
    case 'birds':
    case 'avian':
    case 'birding':
      return <Bird className={className} aria-hidden="true" />;
    case 'fish':
    case 'marine':
    case 'sea':
    case 'ocean':
      return <Fish className={className} aria-hidden="true" />;
    case 'sprout':
    case 'seedling':
    case 'plant':
    case 'plants':
      return <Sprout className={className} aria-hidden="true" />;
    case 'wheat':
    case 'crop':
    case 'crops':
    case 'grain':
    case 'farm':
      return <Wheat className={className} aria-hidden="true" />;
    case 'turtle':
    case 'reptile':
    case 'reptiles':
    case 'tortoise':
      return <Turtle className={className} aria-hidden="true" />;
    case 'paw':
    case 'paw-print':
    case 'paw_print':
    case 'pawprint':
    case 'mammal':
    case 'mammals':
    case 'animal':
    case 'animals':
    case 'pet':
    case 'pets':
      return <PawPrint className={className} aria-hidden="true" />;
    case 'bug':
    case 'bugs':
    case 'insect':
    case 'insects':
      return <Bug className={className} aria-hidden="true" />;
    case 'mushroom':
    case 'mushrooms':
    case 'fungi':
    case 'fungus':
      return <MushroomIcon className={className} />;
    case 'camera':
    case 'photo':
    case 'photography':
      return <Camera className={className} aria-hidden="true" />;
    case 'tree':
    case 'trees':
    case 'forest':
      return <TreePine className={className} aria-hidden="true" />;
    case 'flower':
    case 'flowers':
    case 'wildflower':
      return <Flower2 className={className} aria-hidden="true" />;
    case 'waves':
    case 'water':
      return <Waves className={className} aria-hidden="true" />;
    case 'mountain':
    case 'trail':
    case 'hiking':
      return <Mountain className={className} aria-hidden="true" />;
    case 'compass':
    case 'explore':
      return <Compass className={className} aria-hidden="true" />;
    case 'leaf':
    default:
      return <Leaf className={className} aria-hidden="true" />;
  }
};
