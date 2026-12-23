// South, north, west and east end of where people live in each country, in whole degrees. West is
// larger than east where a country crosses the date line. Made from the positions in
// packages/app-web/src/world/cities.txt, which come from GeoNames (CC BY 4.0).
const table =
  'AD 42 43 1 2;AE 23 26 52 57;AF 30 38 61 72;AG 17 18 -62 -61;AI 18 19 -64 -63;AL 39 43 19 21;AM 39 42 43 47;AO -18 -4 11 23;AR -55 -22 -73 -54;AS -15 -14 -171 -170;AT 46 49 9 17;AU -43 -12 114 154;AW 12 13 -71 -70;AZ 38 42 45 51;BA 42 46 15 20;BB 13 14 -60 -59;BD 20 27 88 93;BE 49 52 2 7;BF 10 15 -5 1;BG 41 45 22 28;BH 26 27 50 51;BI -4 -2 29 31;BJ 6 12 1 4;BL 17 18 -63 -62;BM 32 33 -65 -64;BN 4 5 114 115;BO -23 -10 -70 -57;BQ 12 18 -69 -62;BR -33 3 -73 -34;BS 25 27 -79 -77;BT 26 28 89 90;BW -27 -17 21 29;BY 51 56 23 32;BZ 16 18 -90 -87;CA 42 64 -136 -52;CD -12 5 12 31;CF 4 8 15 23;CG -5 2 11 19;CH 45 48 6 10;CI 4 11 -9 -2;CK -22 -21 -160 -159;CL -54 -18 -110 -68;CM 2 13 9 16;CN 18 53 75 135;CO -5 13 -82 -67;CR 9 11 -86 -83;CU 20 24 -84 -74;CV 14 17 -25 -22;CW 12 13 -69 -68;CX -11 -10 105 106;CY 34 36 33 35;CZ 48 51 12 19;DE 47 55 5 15;DJ 11 12 42 44;DK 54 58 8 13;DM 15 16 -62 -61;DO 18 20 -72 -68;DZ 22 37 -9 10;EC -5 1 -90 -76;EE 57 60 22 29;EG 23 32 27 36;EH 23 28 -16 -13;ER 13 16 36 43;ES 27 44 -18 5;ET 5 15 34 46;FI 59 68 21 31;FJ -19 -17 177 179;FK -52 -51 -58 -57;FM 6 8 151 159;FO 62 63 -7 -6;FR 41 52 -5 10;GA -2 2 8 14;GB 50 61 -8 2;GE 41 44 40 46;GF 4 6 -55 -52;GG 49 50 -3 -2;GH 4 12 -3 1;GI 36 37 -6 -5;GL 60 70 -54 -46;GM 13 14 -17 -14;GN 7 12 -15 -8;GP 16 17 -62 -61;GQ 1 4 8 12;GR 35 42 19 29;GS -55 -54 -37 -36;GT 13 17 -93 -88;GU 13 14 144 145;GW 11 13 -17 -14;GY 6 7 -59 -57;HK 22 23 113 115;HN 13 16 -89 -85;HR 42 47 13 19;HT 18 20 -75 -72;HU 45 49 16 22;ID -11 6 95 141;IE 51 55 -10 -6;IL 29 34 34 36;IM 54 55 -5 -4;IN 8 35 69 96;IQ 29 38 40 49;IR 25 40 44 63;IS 63 67 -24 -18;IT 36 47 7 19;JM 17 19 -79 -76;JO 29 34 35 39;JP 24 46 124 146;KE -5 4 34 42;KG 39 43 69 79;KH 10 15 102 107;KI 1 2 172 173;KM -13 -11 43 45;KN 17 18 -63 -62;KP 37 43 124 131;KR 33 39 126 130;KW 29 30 47 49;KY 19 20 -82 -81;KZ 42 55 51 85;LA 14 21 100 107;LB 33 35 35 37;LC 14 14 -62 -61;LI 47 48 9 10;LK 5 10 79 82;LR 4 8 -11 -7;LS -31 -28 27 29;LT 54 57 21 26;LU 49 50 5 7;LV 55 58 21 28;LY 24 33 12 24;MA 26 36 -12 -1;MD 45 49 27 30;ME 41 44 18 21;MF 18 19 -64 -63;MG -26 -12 43 51;MK 41 43 20 23;ML 10 19 -12 3;MM 9 26 92 101;MN 46 50 96 115;MO 22 23 113 114;MP 15 16 145 146;MQ 14 15 -62 -61;MR 15 23 -18 -5;MS 16 17 -63 -62;MT 35 37 14 15;MU -21 -20 57 58;MV 4 5 73 74;MW -16 -9 33 36;MX 14 33 -118 -86;MY 1 7 100 119;MZ -26 -11 32 41;NA -29 -17 14 25;NC -23 -22 166 167;NE 11 19 1 13;NF -30 -29 167 168;NG 4 14 3 15;NI 11 14 -88 -83;NL 50 54 3 8;NO 58 71 5 24;NP 26 29 80 88;NR -1 0 166 167;NU -20 -19 -170 -169;NZ -47 -35 168 178;OM 17 25 54 60;PA 8 10 -83 -79;PE -19 -3 -82 -69;PF -18 -17 -150 -149;PG -11 -2 141 156;PH 5 21 117 127;PK 24 37 62 76;PL 49 55 14 24;PN -26 -25 -131 -130;PR 17 19 -68 -65;PS 31 33 34 36;PT 32 42 -29 -7;PY -28 -21 -59 -54;QA 25 26 51 52;RE -22 -20 55 56;RO 43 48 20 29;RS 42 47 18 23;RU 41 70 19 178;RW -3 -1 29 31;SA 16 32 36 51;SB -11 -9 159 162;SC -5 -4 55 56;SD 9 22 22 38;SE 55 68 11 25;SG 1 2 103 104;SH -38 -7 -15 -5;SI 45 47 13 16;SJ 70 79 -9 16;SK 47 50 17 23;SL 7 10 -14 -10;SM 43 44 12 13;SN 12 17 -18 -12;SO -2 12 41 52;SR 5 6 -56 -55;SS 3 10 24 33;ST 0 2 6 8;SV 13 15 -90 -88;SX 18 19 -64 -63;SY 32 38 35 42;SZ -27 -26 31 32;TC 21 22 -72 -71;TD 8 18 14 23;TF -50 -49 70 71;TG 6 11 0 2;TH 6 20 98 105;TJ 37 41 67 71;TL -10 -8 125 127;TM 37 42 52 67;TN 32 38 8 12;TO -22 -21 -176 -175;TR 36 43 26 45;TT 10 11 -62 -61;TW 22 27 118 122;TZ -12 -1 29 41;UA 44 53 22 40;UG -2 4 29 35;US 19 65 -162 -67;UY -35 -30 -59 -53;UZ 37 44 58 73;VC 13 14 -62 -61;VE 5 12 -73 -62;VG 18 19 -65 -64;VI 17 19 -65 -64;VN 9 23 103 110;VU -18 -15 167 169;WF -14 -13 -177 -176;WS -14 -13 -172 -171;XK 42 43 20 22;YE 12 17 42 50;YT -13 -12 45 46;ZA -35 -22 17 33;ZM -18 -8 23 34;ZW -23 -16 26 33';

const bounds = new Map(
  table.split(';').map((row) => {
    const [country, ...ends] = row.split(' ');
    return [country!, ends.map(Number) as [number, number, number, number]] as const;
  }),
);

/** Room for nature, islands and small towns that the list of cities leaves out. */
const margin = 3;

/** Whether a position can be in a country. An unknown country is never a contradiction. */
export function mayBeIn(country: string, latitude: number, longitude: number) {
  const known = bounds.get(country);
  if (!known) return true;
  const [south, north, west, east] = known;
  const width = (((east - west) % 360) + 360) % 360;
  const from = (((longitude - west + margin) % 360) + 360) % 360;
  return latitude >= south - margin && latitude <= north + margin && from <= width + 2 * margin;
}
