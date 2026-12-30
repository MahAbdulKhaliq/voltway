// B152: the island the map page mounts. Rendering ChargerMap only after mount keeps the server (and
// the build) from drawing a WebGL map, as client:only did, but the island itself is a normal
// client:load one: with client:only the router's dev build loads the whole page again in a hidden
// iframe on every visit to the map.
import { useEffect, useState, type ComponentProps } from 'react';
import ChargerMap from './ChargerMap.tsx';

export default function MapIsland(props: ComponentProps<typeof ChargerMap>) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted ? <ChargerMap {...props} /> : null;
}
