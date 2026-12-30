import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';

/**
 * Self-contained flat-vector illustration depicting the transformation from
 * manual PG paperwork to digital property management in BinRo PG.
 * Implemented with react-native-svg so no external image asset is required.
 */
export function LoginTransformationIllustration() {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 400 280"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      {/* LEFT ARCH — Traditional Paperwork (Before) */}
      <Path
        d="M22 222V118C22 72.71 58.71 36 104 36H110C155.29 36 192 72.71 192 118V222H22Z"
        fill="#E2E8F0"
      />
      <Line x1="12" y1="222" x2="198" y2="222" stroke="#CBD5E1" strokeWidth="2.5" strokeLinecap="round" />

      {/* RIGHT ARCH — Digital BinRo PG Workspace (After) */}
      <Path
        d="M216 222V118C216 72.71 252.71 36 298 36H306C351.29 36 388 72.71 388 118V222H216Z"
        fill="#EAF2FF"
      />
      <Line x1="208" y1="222" x2="394" y2="222" stroke="#CFE0FC" strokeWidth="2.5" strokeLinecap="round" />

      {/* CENTER TRANSITION ARROW & SPARKLES */}
      <G>
        <Path
          d="M170 144C188 136 192 112 214 106C222 103.8 228 104 234 104"
          fill="none"
          stroke="#75A7F5"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeDasharray="6 6"
        />
        <Path
          d="M226 95L240 104L226 113"
          fill="none"
          stroke="#2563EB"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Sparkle 1 */}
        <Path
          d="M204 78L206 84L212 86L206 88L204 94L202 88L196 86L202 84Z"
          fill="#3974E8"
        />
        {/* Sparkle 2 */}
        <Path
          d="M189 102L190.3 105.7L194 107L190.3 108.3L189 112L187.7 108.3L184 107L187.7 105.7Z"
          fill="#75A7F5"
        />
        <Circle cx="218" cy="126" r="3" fill="#75A7F5" opacity="0.7" />
        <Circle cx="182" cy="124" r="2.5" fill="#93C5FD" />
      </G>

      {/* ===================================================== */}
      {/* LEFT SCENE: TIRED MANAGER + PAPERWORK                 */}
      {/* ===================================================== */}

      {/* Floating Sticky Notes (Left) */}
      <G transform="rotate(-8 148 76)">
        <Rect x="138" y="64" width="20" height="20" rx="2" fill="#FEF3C7" stroke="#F3D28B" strokeWidth="1.2" />
        <Line x1="142" y1="71" x2="154" y2="71" stroke="#D97706" strokeWidth="1.2" opacity="0.45" strokeLinecap="round" />
        <Line x1="142" y1="76" x2="151" y2="76" stroke="#D97706" strokeWidth="1.2" opacity="0.45" strokeLinecap="round" />
      </G>
      <G transform="rotate(10 168 96)">
        <Rect x="158" y="86" width="18" height="18" rx="2" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.2" />
        <Line x1="162" y1="92" x2="172" y2="92" stroke="#94A3B8" strokeWidth="1.2" strokeLinecap="round" />
        <Line x1="162" y1="97" x2="170" y2="97" stroke="#94A3B8" strokeWidth="1.2" strokeLinecap="round" />
      </G>
      <G transform="rotate(6 128 58)">
        <Rect x="118" y="48" width="18" height="18" rx="2" fill="#F1F5F9" stroke="#CBD5E1" strokeWidth="1.2" />
        <Line x1="122" y1="54" x2="132" y2="54" stroke="#94A3B8" strokeWidth="1.2" strokeLinecap="round" />
        <Line x1="122" y1="59" x2="129" y2="59" stroke="#94A3B8" strokeWidth="1.2" strokeLinecap="round" />
      </G>

      {/* Left Chair Back & Base */}
      <Rect x="77" y="122" width="52" height="58" rx="12" fill="#475569" />
      <Rect x="99" y="196" width="8" height="22" fill="#475569" />
      <Line x1="86" y1="220" x2="120" y2="220" stroke="#334155" strokeWidth="3.5" strokeLinecap="round" />

      {/* Tired Property Manager (Left) */}
      <G>
        {/* Torso */}
        <Path
          d="M73 166C73 151 85 142 103 142C121 142 133 151 133 166V176H73V166Z"
          fill="#64748B"
        />
        {/* Collar */}
        <Path d="M95 142L103 153L111 142Z" fill="#FFFFFF" />
        {/* Neck */}
        <Rect x="97" y="132" width="12" height="12" rx="4" fill="#D9A37E" />
        {/* Head */}
        <Circle cx="103" cy="116" r="19" fill="#E0AC86" />
        {/* Hair */}
        <Path
          d="M84 114C84 101 92 94 104 94C115 94 122 101 122 114C120 107 113 103 105 103C96 103 88 106 84 114Z"
          fill="#1E293B"
        />
        {/* Ears */}
        <Circle cx="84" cy="118" r="3.5" fill="#D9A37E" />
        <Circle cx="122" cy="118" r="3.5" fill="#D9A37E" />
        {/* Tired eyebrows & closed eyes */}
        <Line x1="93" y1="112" x2="99" y2="114" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
        <Line x1="107" y1="114" x2="113" y2="112" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
        <Path d="M93 119Q96 121 99 119" fill="none" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
        <Path d="M107 119Q110 121 113 119" fill="none" stroke="#1E293B" strokeWidth="1.6" strokeLinecap="round" />
        {/* Worried mouth */}
        <Path d="M98 128Q103 125 108 128" fill="none" stroke="#7C4D33" strokeWidth="1.6" strokeLinecap="round" />
        {/* Raised hand rubbing temple */}
        <Path
          d="M78 164L76 138L88 118"
          fill="none"
          stroke="#64748B"
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx="89" cy="115" r="5" fill="#E0AC86" />
        {/* Resting right forearm */}
        <Path
          d="M126 164L118 171H104"
          fill="none"
          stroke="#64748B"
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </G>

      {/* Left Desk */}
      <Rect x="28" y="176" width="12" height="46" rx="2" fill="#475569" />
      <Rect x="166" y="176" width="12" height="46" rx="2" fill="#475569" />
      <Rect x="18" y="168" width="170" height="10" rx="4" fill="#CBD5E1" />
      <Rect x="18" y="168" width="170" height="5" rx="2.5" fill="#94A3B8" opacity="0.45" />

      {/* Tall Paper Stack (Left of Desk) */}
      <G>
        <Rect x="26" y="156" width="36" height="12" rx="1.5" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
        <Rect x="28" y="145" width="36" height="12" rx="1.5" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1.2" transform="rotate(-3 46 151)" />
        <Rect x="25" y="134" width="36" height="12" rx="1.5" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" transform="rotate(2 43 140)" />
        <Rect x="27" y="123" width="36" height="12" rx="1.5" fill="#F1F5F9" stroke="#94A3B8" strokeWidth="1.2" transform="rotate(-4 45 129)" />
        <Rect x="26" y="112" width="36" height="12" rx="1.5" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" transform="rotate(1.5 44 118)" />
        <Line x1="32" y1="117" x2="56" y2="117" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" />
        <Line x1="32" y1="128" x2="54" y2="128" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" />
        <Line x1="32" y1="139" x2="55" y2="139" stroke="#CBD5E1" strokeWidth="1.5" strokeLinecap="round" />
      </G>

      {/* Open Ledger Book (Center of Left Desk) */}
      <G>
        <Rect x="77" y="160" width="52" height="11" rx="2" fill="#334155" />
        <Path d="M79 162L103 164V151L79 149Z" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.1" />
        <Path d="M127 162L103 164V151L127 149Z" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1.1" />
        <Line x1="84" y1="154" x2="98" y2="155" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
        <Line x1="84" y1="158" x2="98" y2="159" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
        <Line x1="108" y1="155" x2="122" y2="154" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
        <Line x1="108" y1="159" x2="122" y2="158" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
      </G>

      {/* Calculator & Receipt (Left Desk Edge) */}
      <G>
        <Rect x="59" y="156" width="16" height="14" rx="2.5" fill="#334155" />
        <Rect x="62" y="158.5" width="10" height="3.5" rx="1" fill="#E2E8F0" />
        <Circle cx="63.5" cy="164.5" r="1" fill="#94A3B8" />
        <Circle cx="67" cy="164.5" r="1" fill="#94A3B8" />
        <Circle cx="70.5" cy="164.5" r="1" fill="#94A3B8" />
        {/* Trailing receipt */}
        <Path
          d="M44 176L41 198L46 196L50 199L54 196L57 176Z"
          fill="#FFFFFF"
          stroke="#CBD5E1"
          strokeWidth="1.1"
        />
        <Line x1="45" y1="182" x2="53" y2="182" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
        <Line x1="45" y1="187" x2="51" y2="187" stroke="#CBD5E1" strokeWidth="1.2" strokeLinecap="round" />
      </G>

      {/* Overflowing File Folders (Right of Left Desk) */}
      <G>
        <Rect x="136" y="153" width="40" height="15" rx="2" fill="#E6B86E" stroke="#C99645" strokeWidth="1.1" />
        <Rect x="134" y="140" width="40" height="15" rx="2" fill="#F3D28B" stroke="#C99645" strokeWidth="1.1" transform="rotate(3 154 147)" />
        <Rect x="137" y="128" width="38" height="14" rx="2" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.1" transform="rotate(-4 156 135)" />
        <Rect x="135" y="119" width="40" height="13" rx="2" fill="#EAB308" opacity="0.55" stroke="#CA8A04" strokeWidth="1.1" />
      </G>

      {/* ===================================================== */}
      {/* RIGHT SCENE: HAPPY MANAGER + SMARTPHONE UI            */}
      {/* ===================================================== */}

      {/* Right Ergonomic Chair Back & Base */}
      <Rect x="249" y="120" width="52" height="58" rx="14" fill="#2563EB" />
      <Rect x="271" y="196" width="8" height="22" fill="#94A3B8" />
      <Line x1="258" y1="220" x2="292" y2="220" stroke="#64748B" strokeWidth="3.5" strokeLinecap="round" />

      {/* Happy Relaxed Property Manager (Right) */}
      <G>
        {/* Torso */}
        <Path
          d="M245 166C245 151 257 142 275 142C293 142 305 151 305 166V176H245V166Z"
          fill="#3974E8"
        />
        {/* Crisp White Collar */}
        <Path d="M266 142L275 154L284 142Z" fill="#FFFFFF" />
        {/* Neck */}
        <Rect x="269" y="132" width="12" height="12" rx="4" fill="#D9A37E" />
        {/* Head */}
        <Circle cx="275" cy="116" r="19" fill="#E0AC86" />
        {/* Hair */}
        <Path
          d="M256 114C256 101 264 94 276 94C287 94 294 101 294 114C292 107 285 103 277 103C268 103 260 106 256 114Z"
          fill="#1E293B"
        />
        {/* Ears */}
        <Circle cx="256" cy="118" r="3.5" fill="#D9A37E" />
        <Circle cx="294" cy="118" r="3.5" fill="#D9A37E" />
        {/* Happy Eyes */}
        <Circle cx="268" cy="116" r="2.1" fill="#1E293B" />
        <Circle cx="282" cy="116" r="2.1" fill="#1E293B" />
        {/* Warm Confident Smile */}
        <Path
          d="M268 124Q275 130.5 282 124"
          fill="#FFFFFF"
          stroke="#7C4D33"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        {/* Relaxed Left Arm */}
        <Path
          d="M250 162L258 171H272"
          fill="none"
          stroke="#3974E8"
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Arm Reaching to Smartphone */}
        <Path
          d="M299 162L313 156L320 146"
          fill="none"
          stroke="#3974E8"
          strokeWidth="11"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Circle cx="321" cy="144" r="5" fill="#E0AC86" />
      </G>

      {/* Emerald Checkmark Success Badge */}
      <G>
        <Circle cx="242" cy="94" r="14" fill="#16A36A" />
        <Circle cx="242" cy="94" r="18" fill="#16A36A" opacity="0.16" />
        <Path
          d="M236 94.5L240 98.5L248.5 89.5"
          fill="none"
          stroke="#FFFFFF"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </G>

      {/* Clean Minimal Right Desk */}
      <Rect x="226" y="176" width="9" height="46" rx="2" fill="#94A3B8" />
      <Rect x="358" y="176" width="9" height="46" rx="2" fill="#94A3B8" />
      <Rect x="218" y="168" width="160" height="9" rx="4.5" fill="#FFFFFF" stroke="#CFE0FC" strokeWidth="1.5" />

      {/* Small Potted Plant on Right Desk */}
      <G>
        <Path d="M236 168L233 152H249L246 168Z" fill="#CBD5E1" stroke="#94A3B8" strokeWidth="1" />
        <Path d="M241 152C236 146 232 141 233 135C239 138 241 144 241 152Z" fill="#16A36A" />
        <Path d="M241 152C246 146 250 141 249 135C243 138 241 144 241 152Z" fill="#16A36A" />
        <Path d="M241 152C239 144 239 137 241 131C243 137 243 144 241 152Z" fill="#0F7A4D" />
      </G>

      {/* Modern Smartphone Mockup with Simplified Digital PG Dashboard */}
      <G>
        {/* Soft shadow frame */}
        <Rect x="319" y="66" width="60" height="106" rx="11" fill="#0F172A" opacity="0.08" />
        {/* Phone body */}
        <Rect x="316" y="62" width="60" height="106" rx="11" fill="#0F172A" />
        {/* Screen */}
        <Rect x="320" y="66" width="52" height="98" rx="8" fill="#FFFFFF" />
        {/* Speaker notch */}
        <Rect x="339" y="68.5" width="14" height="3" rx="1.5" fill="#CBD5E1" />
        {/* Blue Hero Card */}
        <Rect x="325" y="75" width="42" height="22" rx="4.5" fill="#2563EB" />
        <Rect x="329" y="80" width="16" height="3.5" rx="1.75" fill="#FFFFFF" opacity="0.9" />
        <Rect x="329" y="87" width="26" height="4.5" rx="2" fill="#93C5FD" />
        {/* Two Mint Status Tiles */}
        <Rect x="325" y="102" width="19.5" height="20" rx="4" fill="#E8F7F0" />
        <Circle cx="334.75" cy="110" r="3.5" fill="#16A36A" />
        <Rect x="329.5" y="116" width="10.5" height="2.5" rx="1.25" fill="#0F7A4D" opacity="0.45" />

        <Rect x="347.5" y="102" width="19.5" height="20" rx="4" fill="#EAF2FF" />
        <Circle cx="357.25" cy="110" r="3.5" fill="#2563EB" />
        <Rect x="352" y="116" width="10.5" height="2.5" rx="1.25" fill="#2563EB" opacity="0.45" />

        {/* Clean Ledger Bars */}
        <Rect x="325" y="128" width="42" height="9" rx="3" fill="#F5F7FC" />
        <Rect x="329" y="131" width="22" height="3" rx="1.5" fill="#2563EB" />
        <Circle cx="360" cy="132.5" r="2.2" fill="#16A36A" />

        <Rect x="325" y="140" width="42" height="9" rx="3" fill="#F5F7FC" />
        <Rect x="329" y="143" width="17" height="3" rx="1.5" fill="#16A36A" />
        <Circle cx="360" cy="144.5" r="2.2" fill="#75A7F5" />

        {/* Home indicator */}
        <Rect x="336" y="158" width="20" height="2.5" rx="1.25" fill="#CBD5E1" />
      </G>
    </Svg>
  );
}
