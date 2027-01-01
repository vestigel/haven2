import { bounds } from '../shared/city.ts'

// Follow the long central street and the avenue above the station. Assign
// entire buildings by their lot center, including loose and falling panels.
const splitX = -212,
  splitZ = -141
export const districts = [
  {
    name: 'Foundry',
    walls: ['#a85039', '#854737', '#c76e48', '#9b4935'],
    trim: '#f7af38',
    glass: '#213643',
    shine: '#496071',
    roof: '#565968',
    grass: '#b6a268',
    paving: '#ad9a85',
    map: '#775141',
    marker: '#ffbf74',
  },
  {
    name: 'Glass Quay',
    walls: ['#99c6db', '#568da5', '#c4dce7', '#6b95ba'],
    trim: '#9cffff',
    glass: '#19466b',
    shine: '#318eb5',
    roof: '#a9cbdb',
    grass: '#65ae95',
    paving: '#bfd3da',
    map: '#2c5878',
    marker: '#88e9ff',
  },
  {
    name: 'Garden Market',
    walls: ['#efc983', '#ffdba0', '#ebb469', '#ffefbf'],
    trim: '#187566',
    glass: '#244d48',
    shine: '#5f9b81',
    roof: '#cf6941',
    grass: '#7eb553',
    paving: '#e8c59e',
    map: '#35634c',
    marker: '#baffad',
  },
  {
    name: 'Ocean Drive',
    walls: ['#ffe6c6', '#ff97a2', '#75d4c3', '#fada75', '#eeeeeb', '#dc9e8f'],
    trim: '#ff6059',
    glass: '#265374',
    shine: '#4894a5',
    roof: '#efe1c7',
    grass: '#92bf65',
    paving: '#e9d7cf',
    map: '#725669',
    marker: '#ffc4d6',
  },
].map((theme, i) => ({
  ...theme,
  west: i % 2 ? splitX : bounds.west,
  east: i % 2 ? bounds.east : splitX,
  north: i < 2 ? bounds.north : splitZ,
  south: i < 2 ? splitZ : bounds.south,
}))

export function districtStyle({ x, z }: { x: number; z: number }) {
  return districts[(x < splitX ? 0 : 1) + (z < splitZ ? 0 : 2)]
}
