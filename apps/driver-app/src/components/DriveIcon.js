import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
const paths = {
  home: 'M3 11L12 3L21 11V21H15V14H9V21H3Z',
  trips: 'M7 4H17Q20 4 20 7V18H4V7Q4 4 7 4ZM4 10H20M8 4V2M16 4V2M8 14H8.1M16 14H16.1M7 18V21M17 18V21',
  vehicle: 'M3 12L6 5H18L21 12V19H3ZM3 12H21M7 16H7.1M17 16H17.1M6 19V22M18 19V22',
  profile: 'M4 21V19Q4 13 12 13Q20 13 20 19V21M16 7A4 4 0 1 1 8 7A4 4 0 1 1 16 7',
  verification: 'M12 2L21 6V12Q20 19 12 22Q4 19 3 12V6ZM8 12L11 15L16 9',
  notifications: 'M5 17V10Q5 4 12 4Q19 4 19 10V17L21 19H3ZM9 22H15M12 2V4',
  history: 'M3 10A9 9 0 1 1 4 18M3 3V10H10M12 7V13L16 15',
  performance: 'M4 21V13H8V21M10 21V8H14V21M16 21V3H20V21',
  gps: 'M19 9Q19 15 12 22Q5 15 5 9A7 7 0 1 1 19 9ZM15 9A3 3 0 1 1 9 9A3 3 0 1 1 15 9',
  back: 'M14 5L7 12L14 19', arrow: 'M9 5L16 12L9 19',
};
export default function DriveIcon({ name, color = '#2F6F9D', size = 24 }) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}>
    {name === 'qr' ? <><Rect x="3" y="3" width="6" height="6" rx="1" /><Rect x="15" y="3" width="6" height="6" rx="1" /><Rect x="3" y="15" width="6" height="6" rx="1" /><Path d="M15 15H18V18H21V21H15Z" /></> : name === 'roster' ? <><Circle cx="9" cy="7" r="3" /><Path d="M2 20V18Q2 12 9 12Q16 12 16 18V20M17 4Q23 7 17 10M19 13Q23 14 23 20" /></> : <Path d={paths[name] || paths.trips} />}
  </Svg>;
}
