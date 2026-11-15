import React from 'react';
import { useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

// Original Sky Drive artwork. Decorative route, not a live map or tracking view.
export default function DriveArtwork({ variant = 'journey', compact = false, status = 'pending' }) {
  const { width } = useWindowDimensions();
  return <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: '100%', aspectRatio: compact || width < 350 ? 3 : 1.95 }}>
    <Svg width="100%" height="100%" viewBox="0 0 360 185">
      <Path d="M18 133C-7 65 53 17 127 39C174 53 200 5 268 25C340 46 374 125 324 154H55Z" fill="#EAF3FA" />
      <Circle cx="289" cy="44" r="22" fill="#FFCB70" />
      <Path d="M18 127H64V104H80V91H86V104H104V127M262 126V89H273V71H277V89H289V126M299 127V103H322V127" fill="none" stroke="#CDDFED" strokeWidth="3" />
      <Path d="M10 163H290Q339 163 339 135Q339 114 318 114" fill="none" stroke="#C4DAEB" strokeWidth="12" strokeLinecap="round" />
      <Path d="M10 163H290Q339 163 339 135Q339 114 318 114" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeDasharray="7 7" />
      <Circle cx="318" cy="114" r="5" fill="#2F6F9D" />
      {variant === 'review' ? <G>
        <Rect x="121" y="43" width="111" height="108" rx="14" fill="#FFFFFF" stroke="#B4D0E4" strokeWidth="2" />
        <Rect x="144" y="35" width="64" height="18" rx="8" fill="#2F6F9D" />
        <Circle cx="152" cy="81" r="10" fill="#FFCB70" /><Path d="M174 78H212M174 87H198M142 109H211M142 121H199M142 133H181" stroke="#A5C5DC" strokeWidth="4" strokeLinecap="round" />
        <Circle cx="231" cy="133" r="23" fill={status === 'rejected' ? '#B23946' : status === 'approved' ? '#236B50' : '#2F6F9D'} />
        <Path d={status === 'approved' ? 'M220 133L228 141L242 125' : status === 'rejected' ? 'M231 121V135M231 143V144' : 'M231 120V133L240 138'} fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </G> : <G>
        <Ellipse cx="190" cy="150" rx="115" ry="8" fill="#D6E5F0" />
        <Path d="M105 109L129 76Q134 68 148 68H211Q220 68 230 81L253 108L278 114Q288 117 288 128V141H92V124Q92 115 105 109Z" fill="#2F6F9D" />
        <Path d="M134 81Q137 77 147 77H171V105H116ZM181 77H209Q215 77 221 85L238 105H181Z" fill="#DCEFF9" />
        <Path d="M100 115H280M177 108V136" stroke="#5591BC" strokeWidth="2" />
        <Rect x="186" y="114" width="14" height="3" rx="1.5" fill="#C8E0EF" />
        <Path d="M271 118H284V127H271Z" fill="#FFCB70" /><Rect x="96" y="121" width="8" height="7" rx="2" fill="#F5F9FD" />
        <Circle cx="128" cy="141" r="16" fill="#19324A" /><Circle cx="128" cy="141" r="7" fill="#D8E7F1" /><Circle cx="252" cy="141" r="16" fill="#19324A" /><Circle cx="252" cy="141" r="7" fill="#D8E7F1" />
        <Path d="M47 117Q45 91 58 84Q74 85 75 116L79 144H43Z" fill="#19324A" />
        <Path d="M50 84Q41 70 47 57Q51 48 61 50Q76 51 77 66L71 89Z" fill="#2F6F9D" />
        <Path d="M55 59Q69 55 70 65L68 76Q62 83 56 76Z" fill="#DDA888" />
        <Path d="M50 86L41 114L57 121L66 94M68 88L84 109L99 107" fill="none" stroke="#FFCB70" strokeWidth="9" strokeLinecap="round" />
        <Path d="M51 141L49 157M70 142L75 157" stroke="#19324A" strokeWidth="8" strokeLinecap="round" />
        <Path d="M43 158H53M71 158H82" stroke="#2F6F9D" strokeWidth="5" strokeLinecap="round" />
      </G>}
      <Path d="M29 43H48M38.5 34V52" stroke="#FFCB70" strokeWidth="3" strokeLinecap="round" />
      <Circle cx="313" cy="80" r="3" fill="#7FAAC9" />
    </Svg>
  </View>;
}
