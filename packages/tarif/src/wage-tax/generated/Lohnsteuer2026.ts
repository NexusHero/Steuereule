// Generated from the BMF pseudocode Lohnsteuer2026.xml (Stand 2025-10-23 12:40, SHA-256 63d8981646d139eba2f4dd990c13b43c4fb3883b402a5a40cddf253aa7aa96b4)
// by packages/tarif/scripts/generate-wage-tax.mjs. Do not edit: regenerate. Names and statements are the BMF's.
import { BigDecimal } from '../big-decimal'

/** An index into a table of the PAP; outside the table it throws, as Java does. */
function at(table: readonly BigDecimal[], index: number): BigDecimal {
  const value = table[index]
  if (value === undefined) throw new RangeError(`index ${index} outside the table`)
  return value
}

const TAB1: readonly BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf(0.4), BigDecimal.valueOf(0.384), BigDecimal.valueOf(0.368), BigDecimal.valueOf(0.352), BigDecimal.valueOf(0.336), BigDecimal.valueOf(0.32), BigDecimal.valueOf(0.304), BigDecimal.valueOf(0.288), BigDecimal.valueOf(0.272), BigDecimal.valueOf(0.256), BigDecimal.valueOf(0.24), BigDecimal.valueOf(0.224), BigDecimal.valueOf(0.208), BigDecimal.valueOf(0.192), BigDecimal.valueOf(0.176), BigDecimal.valueOf(0.16), BigDecimal.valueOf(0.152), BigDecimal.valueOf(0.144), BigDecimal.valueOf(0.14), BigDecimal.valueOf(0.136), BigDecimal.valueOf(0.132), BigDecimal.valueOf(0.128), BigDecimal.valueOf(0.124), BigDecimal.valueOf(0.12), BigDecimal.valueOf(0.116), BigDecimal.valueOf(0.112), BigDecimal.valueOf(0.108), BigDecimal.valueOf(0.104), BigDecimal.valueOf(0.1), BigDecimal.valueOf(0.096), BigDecimal.valueOf(0.092), BigDecimal.valueOf(0.088), BigDecimal.valueOf(0.084), BigDecimal.valueOf(0.08), BigDecimal.valueOf(0.076), BigDecimal.valueOf(0.072), BigDecimal.valueOf(0.068), BigDecimal.valueOf(0.064), BigDecimal.valueOf(0.06), BigDecimal.valueOf(0.056), BigDecimal.valueOf(0.052), BigDecimal.valueOf(0.048), BigDecimal.valueOf(0.044), BigDecimal.valueOf(0.04), BigDecimal.valueOf(0.036), BigDecimal.valueOf(0.032), BigDecimal.valueOf(0.028), BigDecimal.valueOf(0.024), BigDecimal.valueOf(0.02), BigDecimal.valueOf(0.016), BigDecimal.valueOf(0.012), BigDecimal.valueOf(0.008), BigDecimal.valueOf(0.004), BigDecimal.valueOf(0)]
const TAB2: readonly BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf(3000), BigDecimal.valueOf(2880), BigDecimal.valueOf(2760), BigDecimal.valueOf(2640), BigDecimal.valueOf(2520), BigDecimal.valueOf(2400), BigDecimal.valueOf(2280), BigDecimal.valueOf(2160), BigDecimal.valueOf(2040), BigDecimal.valueOf(1920), BigDecimal.valueOf(1800), BigDecimal.valueOf(1680), BigDecimal.valueOf(1560), BigDecimal.valueOf(1440), BigDecimal.valueOf(1320), BigDecimal.valueOf(1200), BigDecimal.valueOf(1140), BigDecimal.valueOf(1080), BigDecimal.valueOf(1050), BigDecimal.valueOf(1020), BigDecimal.valueOf(990), BigDecimal.valueOf(960), BigDecimal.valueOf(930), BigDecimal.valueOf(900), BigDecimal.valueOf(870), BigDecimal.valueOf(840), BigDecimal.valueOf(810), BigDecimal.valueOf(780), BigDecimal.valueOf(750), BigDecimal.valueOf(720), BigDecimal.valueOf(690), BigDecimal.valueOf(660), BigDecimal.valueOf(630), BigDecimal.valueOf(600), BigDecimal.valueOf(570), BigDecimal.valueOf(540), BigDecimal.valueOf(510), BigDecimal.valueOf(480), BigDecimal.valueOf(450), BigDecimal.valueOf(420), BigDecimal.valueOf(390), BigDecimal.valueOf(360), BigDecimal.valueOf(330), BigDecimal.valueOf(300), BigDecimal.valueOf(270), BigDecimal.valueOf(240), BigDecimal.valueOf(210), BigDecimal.valueOf(180), BigDecimal.valueOf(150), BigDecimal.valueOf(120), BigDecimal.valueOf(90), BigDecimal.valueOf(60), BigDecimal.valueOf(30), BigDecimal.valueOf(0)]
const TAB3: readonly BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf(900), BigDecimal.valueOf(864), BigDecimal.valueOf(828), BigDecimal.valueOf(792), BigDecimal.valueOf(756), BigDecimal.valueOf(720), BigDecimal.valueOf(684), BigDecimal.valueOf(648), BigDecimal.valueOf(612), BigDecimal.valueOf(576), BigDecimal.valueOf(540), BigDecimal.valueOf(504), BigDecimal.valueOf(468), BigDecimal.valueOf(432), BigDecimal.valueOf(396), BigDecimal.valueOf(360), BigDecimal.valueOf(342), BigDecimal.valueOf(324), BigDecimal.valueOf(315), BigDecimal.valueOf(306), BigDecimal.valueOf(297), BigDecimal.valueOf(288), BigDecimal.valueOf(279), BigDecimal.valueOf(270), BigDecimal.valueOf(261), BigDecimal.valueOf(252), BigDecimal.valueOf(243), BigDecimal.valueOf(234), BigDecimal.valueOf(225), BigDecimal.valueOf(216), BigDecimal.valueOf(207), BigDecimal.valueOf(198), BigDecimal.valueOf(189), BigDecimal.valueOf(180), BigDecimal.valueOf(171), BigDecimal.valueOf(162), BigDecimal.valueOf(153), BigDecimal.valueOf(144), BigDecimal.valueOf(135), BigDecimal.valueOf(126), BigDecimal.valueOf(117), BigDecimal.valueOf(108), BigDecimal.valueOf(99), BigDecimal.valueOf(90), BigDecimal.valueOf(81), BigDecimal.valueOf(72), BigDecimal.valueOf(63), BigDecimal.valueOf(54), BigDecimal.valueOf(45), BigDecimal.valueOf(36), BigDecimal.valueOf(27), BigDecimal.valueOf(18), BigDecimal.valueOf(9), BigDecimal.valueOf(0)]
const TAB4: readonly BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf(0.4), BigDecimal.valueOf(0.384), BigDecimal.valueOf(0.368), BigDecimal.valueOf(0.352), BigDecimal.valueOf(0.336), BigDecimal.valueOf(0.32), BigDecimal.valueOf(0.304), BigDecimal.valueOf(0.288), BigDecimal.valueOf(0.272), BigDecimal.valueOf(0.256), BigDecimal.valueOf(0.24), BigDecimal.valueOf(0.224), BigDecimal.valueOf(0.208), BigDecimal.valueOf(0.192), BigDecimal.valueOf(0.176), BigDecimal.valueOf(0.16), BigDecimal.valueOf(0.152), BigDecimal.valueOf(0.144), BigDecimal.valueOf(0.14), BigDecimal.valueOf(0.136), BigDecimal.valueOf(0.132), BigDecimal.valueOf(0.128), BigDecimal.valueOf(0.124), BigDecimal.valueOf(0.12), BigDecimal.valueOf(0.116), BigDecimal.valueOf(0.112), BigDecimal.valueOf(0.108), BigDecimal.valueOf(0.104), BigDecimal.valueOf(0.1), BigDecimal.valueOf(0.096), BigDecimal.valueOf(0.092), BigDecimal.valueOf(0.088), BigDecimal.valueOf(0.084), BigDecimal.valueOf(0.08), BigDecimal.valueOf(0.076), BigDecimal.valueOf(0.072), BigDecimal.valueOf(0.068), BigDecimal.valueOf(0.064), BigDecimal.valueOf(0.06), BigDecimal.valueOf(0.056), BigDecimal.valueOf(0.052), BigDecimal.valueOf(0.048), BigDecimal.valueOf(0.044), BigDecimal.valueOf(0.04), BigDecimal.valueOf(0.036), BigDecimal.valueOf(0.032), BigDecimal.valueOf(0.028), BigDecimal.valueOf(0.024), BigDecimal.valueOf(0.02), BigDecimal.valueOf(0.016), BigDecimal.valueOf(0.012), BigDecimal.valueOf(0.008), BigDecimal.valueOf(0.004), BigDecimal.valueOf(0)]
const TAB5: readonly BigDecimal[] = [BigDecimal.ZERO, BigDecimal.valueOf(1900), BigDecimal.valueOf(1824), BigDecimal.valueOf(1748), BigDecimal.valueOf(1672), BigDecimal.valueOf(1596), BigDecimal.valueOf(1520), BigDecimal.valueOf(1444), BigDecimal.valueOf(1368), BigDecimal.valueOf(1292), BigDecimal.valueOf(1216), BigDecimal.valueOf(1140), BigDecimal.valueOf(1064), BigDecimal.valueOf(988), BigDecimal.valueOf(912), BigDecimal.valueOf(836), BigDecimal.valueOf(760), BigDecimal.valueOf(722), BigDecimal.valueOf(684), BigDecimal.valueOf(665), BigDecimal.valueOf(646), BigDecimal.valueOf(627), BigDecimal.valueOf(608), BigDecimal.valueOf(589), BigDecimal.valueOf(570), BigDecimal.valueOf(551), BigDecimal.valueOf(532), BigDecimal.valueOf(513), BigDecimal.valueOf(494), BigDecimal.valueOf(475), BigDecimal.valueOf(456), BigDecimal.valueOf(437), BigDecimal.valueOf(418), BigDecimal.valueOf(399), BigDecimal.valueOf(380), BigDecimal.valueOf(361), BigDecimal.valueOf(342), BigDecimal.valueOf(323), BigDecimal.valueOf(304), BigDecimal.valueOf(285), BigDecimal.valueOf(266), BigDecimal.valueOf(247), BigDecimal.valueOf(228), BigDecimal.valueOf(209), BigDecimal.valueOf(190), BigDecimal.valueOf(171), BigDecimal.valueOf(152), BigDecimal.valueOf(133), BigDecimal.valueOf(114), BigDecimal.valueOf(95), BigDecimal.valueOf(76), BigDecimal.valueOf(57), BigDecimal.valueOf(38), BigDecimal.valueOf(19), BigDecimal.valueOf(0)]
const ZAHL1: BigDecimal = BigDecimal.ONE
const ZAHL2: BigDecimal = BigDecimal.valueOf(2)
const ZAHL5: BigDecimal = BigDecimal.valueOf(5)
const ZAHL7: BigDecimal = BigDecimal.valueOf(7)
const ZAHL12: BigDecimal = BigDecimal.valueOf(12)
const ZAHL100: BigDecimal = BigDecimal.valueOf(100)
const ZAHL360: BigDecimal = BigDecimal.valueOf(360)
const ZAHL500: BigDecimal = BigDecimal.valueOf(500)
const ZAHL700: BigDecimal = BigDecimal.valueOf(700)
const ZAHL1000: BigDecimal = BigDecimal.valueOf(1000)
const ZAHL10000: BigDecimal = BigDecimal.valueOf(10000)

export class Lohnsteuer2026 {
  af: number = 1
  AJAHR: number = 0
  ALTER1: number = 0
  ALV: number = 0
  f: number = 1.0
  JFREIB: BigDecimal = BigDecimal.ZERO
  JHINZU: BigDecimal = BigDecimal.ZERO
  JRE4: BigDecimal = BigDecimal.ZERO
  JRE4ENT: BigDecimal = BigDecimal.ZERO
  JVBEZ: BigDecimal = BigDecimal.ZERO
  KRV: number = 0
  KVZ: BigDecimal = BigDecimal.ZERO
  LZZ: number = 1
  LZZFREIB: BigDecimal = BigDecimal.ZERO
  LZZHINZU: BigDecimal = BigDecimal.ZERO
  MBV: BigDecimal = BigDecimal.ZERO
  PKPV: BigDecimal = BigDecimal.ZERO
  PKPVAGZ: BigDecimal = BigDecimal.ZERO
  PKV: number = 0
  PVA: BigDecimal = BigDecimal.ZERO
  PVS: number = 0
  PVZ: number = 0
  R: number = 0
  RE4: BigDecimal = BigDecimal.ZERO
  SONSTB: BigDecimal = BigDecimal.ZERO
  SONSTENT: BigDecimal = BigDecimal.ZERO
  STERBE: BigDecimal = BigDecimal.ZERO
  STKL: number = 1
  VBEZ: BigDecimal = BigDecimal.ZERO
  VBEZM: BigDecimal = BigDecimal.ZERO
  VBEZS: BigDecimal = BigDecimal.ZERO
  VBS: BigDecimal = BigDecimal.ZERO
  VJAHR: number = 0
  ZKF: BigDecimal = BigDecimal.ZERO
  ZMVB: number = 0
  BK: BigDecimal = BigDecimal.ZERO
  BKS: BigDecimal = BigDecimal.ZERO
  LSTLZZ: BigDecimal = BigDecimal.ZERO
  SOLZLZZ: BigDecimal = BigDecimal.ZERO
  SOLZS: BigDecimal = BigDecimal.ZERO
  STS: BigDecimal = BigDecimal.ZERO
  VFRB: BigDecimal = BigDecimal.ZERO
  VFRBS1: BigDecimal = BigDecimal.ZERO
  VFRBS2: BigDecimal = BigDecimal.ZERO
  WVFRB: BigDecimal = BigDecimal.ZERO
  WVFRBO: BigDecimal = BigDecimal.ZERO
  WVFRBM: BigDecimal = BigDecimal.ZERO
  ALTE: BigDecimal = BigDecimal.ZERO
  ANP: BigDecimal = BigDecimal.ZERO
  ANTEIL1: BigDecimal = BigDecimal.ZERO
  AVSATZAN: BigDecimal = BigDecimal.ZERO
  BBGKVPV: BigDecimal = BigDecimal.ZERO
  BBGRVALV: BigDecimal = BigDecimal.ZERO
  BMG: BigDecimal = BigDecimal.ZERO
  DIFF: BigDecimal = BigDecimal.ZERO
  EFA: BigDecimal = BigDecimal.ZERO
  FVB: BigDecimal = BigDecimal.ZERO
  FVBSO: BigDecimal = BigDecimal.ZERO
  FVBZ: BigDecimal = BigDecimal.ZERO
  FVBZSO: BigDecimal = BigDecimal.ZERO
  GFB: BigDecimal = BigDecimal.ZERO
  HBALTE: BigDecimal = BigDecimal.ZERO
  HFVB: BigDecimal = BigDecimal.ZERO
  HFVBZ: BigDecimal = BigDecimal.ZERO
  HFVBZSO: BigDecimal = BigDecimal.ZERO
  HOCH: BigDecimal = BigDecimal.ZERO
  J: number = 0
  JBMG: BigDecimal = BigDecimal.ZERO
  JLFREIB: BigDecimal = BigDecimal.ZERO
  JLHINZU: BigDecimal = BigDecimal.ZERO
  JW: BigDecimal = BigDecimal.ZERO
  K: number = 0
  KFB: BigDecimal = BigDecimal.ZERO
  KVSATZAN: BigDecimal = BigDecimal.ZERO
  KZTAB: number = 0
  LSTJAHR: BigDecimal = BigDecimal.ZERO
  LSTOSO: BigDecimal = BigDecimal.ZERO
  LSTSO: BigDecimal = BigDecimal.ZERO
  MIST: BigDecimal = BigDecimal.ZERO
  PKPVAGZJ: BigDecimal = BigDecimal.ZERO
  PVSATZAN: BigDecimal = BigDecimal.ZERO
  RVSATZAN: BigDecimal = BigDecimal.ZERO
  RW: BigDecimal = BigDecimal.ZERO
  SAP: BigDecimal = BigDecimal.ZERO
  SOLZFREI: BigDecimal = BigDecimal.ZERO
  SOLZJ: BigDecimal = BigDecimal.ZERO
  SOLZMIN: BigDecimal = BigDecimal.ZERO
  SOLZSBMG: BigDecimal = BigDecimal.ZERO
  SOLZSZVE: BigDecimal = BigDecimal.ZERO
  ST: BigDecimal = BigDecimal.ZERO
  ST1: BigDecimal = BigDecimal.ZERO
  ST2: BigDecimal = BigDecimal.ZERO
  VBEZB: BigDecimal = BigDecimal.ZERO
  VBEZBSO: BigDecimal = BigDecimal.ZERO
  VERGL: BigDecimal = BigDecimal.ZERO
  VSPHB: BigDecimal = BigDecimal.ZERO
  VSP: BigDecimal = BigDecimal.ZERO
  VSPN: BigDecimal = BigDecimal.ZERO
  VSPALV: BigDecimal = BigDecimal.ZERO
  VSPKVPV: BigDecimal = BigDecimal.ZERO
  VSPR: BigDecimal = BigDecimal.ZERO
  W1STKL5: BigDecimal = BigDecimal.ZERO
  W2STKL5: BigDecimal = BigDecimal.ZERO
  W3STKL5: BigDecimal = BigDecimal.ZERO
  X: BigDecimal = BigDecimal.ZERO
  Y: BigDecimal = BigDecimal.ZERO
  ZRE4: BigDecimal = BigDecimal.ZERO
  ZRE4J: BigDecimal = BigDecimal.ZERO
  ZRE4VP: BigDecimal = BigDecimal.ZERO
  ZRE4VPR: BigDecimal = BigDecimal.ZERO
  ZTABFB: BigDecimal = BigDecimal.ZERO
  ZVBEZ: BigDecimal = BigDecimal.ZERO
  ZVBEZJ: BigDecimal = BigDecimal.ZERO
  ZVE: BigDecimal = BigDecimal.ZERO
  ZX: BigDecimal = BigDecimal.ZERO
  ZZX: BigDecimal = BigDecimal.ZERO

  /** MAIN of the PAP: reads the inputs, sets the outputs. */
  run(): void {
    this.MPARA()
    this.MRE4JL()
    this.VBEZBSO = BigDecimal.ZERO
    this.MRE4()
    this.MRE4ABZ()
    this.MBERECH()
    this.MSONST()
  }

  private MPARA(): void {
    this.BBGRVALV = BigDecimal.valueOf(101400)
    this.AVSATZAN = BigDecimal.valueOf(0.013)
    this.RVSATZAN = BigDecimal.valueOf(0.093)
    this.BBGKVPV = BigDecimal.valueOf(69750)
    this.KVSATZAN = (this.KVZ.divide(ZAHL2).divide(ZAHL100)).add(BigDecimal.valueOf(0.07))
    if (this.PVS === 1) {
      this.PVSATZAN = BigDecimal.valueOf(0.023)
    } else {
      this.PVSATZAN = BigDecimal.valueOf(0.018)
    }
    if (this.PVZ === 1) {
      this.PVSATZAN = this.PVSATZAN.add(BigDecimal.valueOf(0.006))
    } else {
      this.PVSATZAN = this.PVSATZAN.subtract(this.PVA.multiply(BigDecimal.valueOf(0.0025)))
    }
    this.W1STKL5 = BigDecimal.valueOf(14071)
    this.W2STKL5 = BigDecimal.valueOf(34939)
    this.W3STKL5 = BigDecimal.valueOf(222260)
    this.GFB = BigDecimal.valueOf(12348)
    this.SOLZFREI = BigDecimal.valueOf(20350)
  }

  private MRE4JL(): void {
    if (this.LZZ === 1) {
      this.ZRE4J = this.RE4.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
      this.ZVBEZJ = this.VBEZ.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
      this.JLFREIB = this.LZZFREIB.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
      this.JLHINZU = this.LZZHINZU.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
    } else {
      if (this.LZZ === 2) {
        this.ZRE4J = (this.RE4.multiply(ZAHL12)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
        this.ZVBEZJ = (this.VBEZ.multiply(ZAHL12)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
        this.JLFREIB = (this.LZZFREIB.multiply(ZAHL12)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
        this.JLHINZU = (this.LZZHINZU.multiply(ZAHL12)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
      } else {
        if (this.LZZ === 3) {
          this.ZRE4J = (this.RE4.multiply(ZAHL360)).divide(ZAHL700, 2, BigDecimal.ROUND_DOWN)
          this.ZVBEZJ = (this.VBEZ.multiply(ZAHL360)).divide(ZAHL700, 2, BigDecimal.ROUND_DOWN)
          this.JLFREIB = (this.LZZFREIB.multiply(ZAHL360)).divide(ZAHL700, 2, BigDecimal.ROUND_DOWN)
          this.JLHINZU = (this.LZZHINZU.multiply(ZAHL360)).divide(ZAHL700, 2, BigDecimal.ROUND_DOWN)
        } else {
          this.ZRE4J = (this.RE4.multiply(ZAHL360)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
          this.ZVBEZJ = (this.VBEZ.multiply(ZAHL360)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
          this.JLFREIB = (this.LZZFREIB.multiply(ZAHL360)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
          this.JLHINZU = (this.LZZHINZU.multiply(ZAHL360)).divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
        }
      }
    }
    if (this.af === 0) {
      this.f = 1
    }
  }

  private MRE4(): void {
    if (this.ZVBEZJ.compareTo(BigDecimal.ZERO) === 0) {
      this.FVBZ = BigDecimal.ZERO
      this.FVB = BigDecimal.ZERO
      this.FVBZSO = BigDecimal.ZERO
      this.FVBSO = BigDecimal.ZERO
    } else {
      if (this.VJAHR < 2006) {
        this.J = 1
      } else {
        if (this.VJAHR < 2058) {
          this.J = this.VJAHR - 2004
        } else {
          this.J = 54
        }
      }
      if (this.LZZ === 1) {
        this.VBEZB = (this.VBEZM.multiply(BigDecimal.valueOf(this.ZMVB))).add(this.VBEZS)
        this.HFVB = at(TAB2, this.J).divide(ZAHL12).multiply(BigDecimal.valueOf(this.ZMVB)).setScale(0, BigDecimal.ROUND_UP)
        this.FVBZ = at(TAB3, this.J).divide(ZAHL12).multiply(BigDecimal.valueOf(this.ZMVB)).setScale(0, BigDecimal.ROUND_UP)
      } else {
        this.VBEZB = ((this.VBEZM.multiply(ZAHL12)).add(this.VBEZS)).setScale(2, BigDecimal.ROUND_DOWN)
        this.HFVB = at(TAB2, this.J)
        this.FVBZ = at(TAB3, this.J)
      }
      this.FVB = ((this.VBEZB.multiply(at(TAB1, this.J)))).divide(ZAHL100).setScale(2, BigDecimal.ROUND_UP)
      if (this.FVB.compareTo(this.HFVB) === 1) {
        this.FVB = this.HFVB
      }
      if (this.FVB.compareTo(this.ZVBEZJ) === 1) {
        this.FVB = this.ZVBEZJ
      }
      this.FVBSO = (this.FVB.add((this.VBEZBSO.multiply(at(TAB1, this.J))).divide(ZAHL100))).setScale(2, BigDecimal.ROUND_UP)
      if (this.FVBSO.compareTo(at(TAB2, this.J)) === 1) {
        this.FVBSO = at(TAB2, this.J)
      }
      this.HFVBZSO = (((this.VBEZB.add(this.VBEZBSO)).divide(ZAHL100)).subtract(this.FVBSO)).setScale(2, BigDecimal.ROUND_DOWN)
      this.FVBZSO = (this.FVBZ.add((this.VBEZBSO).divide(ZAHL100))).setScale(0, BigDecimal.ROUND_UP)
      if (this.FVBZSO.compareTo(this.HFVBZSO) === 1) {
        this.FVBZSO = this.HFVBZSO.setScale(0, BigDecimal.ROUND_UP)
      }
      if (this.FVBZSO.compareTo(at(TAB3, this.J)) === 1) {
        this.FVBZSO = at(TAB3, this.J)
      }
      this.HFVBZ = ((this.VBEZB.divide(ZAHL100)).subtract(this.FVB)).setScale(2, BigDecimal.ROUND_DOWN)
      if (this.FVBZ.compareTo(this.HFVBZ) === 1) {
        this.FVBZ = this.HFVBZ.setScale(0, BigDecimal.ROUND_UP)
      }
    }
    this.MRE4ALTE()
  }

  private MRE4ALTE(): void {
    if (this.ALTER1 === 0) {
      this.ALTE = BigDecimal.ZERO
    } else {
      if (this.AJAHR < 2006) {
        this.K = 1
      } else {
        if (this.AJAHR < 2058) {
          this.K = this.AJAHR - 2004
        } else {
          this.K = 54
        }
      }
      this.BMG = this.ZRE4J.subtract(this.ZVBEZJ)
      this.ALTE = (this.BMG.multiply(at(TAB4, this.K))).setScale(0, BigDecimal.ROUND_UP)
      this.HBALTE = at(TAB5, this.K)
      if (this.ALTE.compareTo(this.HBALTE) === 1) {
        this.ALTE = this.HBALTE
      }
    }
  }

  private MRE4ABZ(): void {
    this.ZRE4 = (this.ZRE4J.subtract(this.FVB).subtract(this.ALTE).subtract(this.JLFREIB).add(this.JLHINZU)).setScale(2, BigDecimal.ROUND_DOWN)
    if (this.ZRE4.compareTo(BigDecimal.ZERO) === -1) {
      this.ZRE4 = BigDecimal.ZERO
    }
    this.ZRE4VP = this.ZRE4J
    this.ZVBEZ = this.ZVBEZJ.subtract(this.FVB).setScale(2, BigDecimal.ROUND_DOWN)
    if (this.ZVBEZ.compareTo(BigDecimal.ZERO) === -1) {
      this.ZVBEZ = BigDecimal.ZERO
    }
  }

  private MBERECH(): void {
    this.MZTABFB()
    this.VFRB = ((this.ANP.add(this.FVB.add(this.FVBZ))).multiply(ZAHL100)).setScale(0, BigDecimal.ROUND_DOWN)
    this.MLSTJAHR()
    this.WVFRB = ((this.ZVE.subtract(this.GFB)).multiply(ZAHL100)).setScale(0, BigDecimal.ROUND_DOWN)
    if (this.WVFRB.compareTo(BigDecimal.ZERO) === -1) {
      this.WVFRB = BigDecimal.ZERO
    }
    this.LSTJAHR = (this.ST.multiply(BigDecimal.valueOf(this.f))).setScale(0, BigDecimal.ROUND_DOWN)
    this.UPLSTLZZ()
    if (this.ZKF.compareTo(BigDecimal.ZERO) === 1) {
      this.ZTABFB = this.ZTABFB.add(this.KFB)
      this.MRE4ABZ()
      this.MLSTJAHR()
      this.JBMG = (this.ST.multiply(BigDecimal.valueOf(this.f))).setScale(0, BigDecimal.ROUND_DOWN)
    } else {
      this.JBMG = this.LSTJAHR
    }
    this.MSOLZ()
  }

  private MZTABFB(): void {
    this.ANP = BigDecimal.ZERO
    if (this.ZVBEZ.compareTo(BigDecimal.ZERO) >= 0 && this.ZVBEZ.compareTo(this.FVBZ) === -1) {
      this.FVBZ = BigDecimal.valueOf(this.ZVBEZ.longValue())
    }
    if (this.STKL < 6) {
      if (this.ZVBEZ.compareTo(BigDecimal.ZERO) === 1) {
        if ((this.ZVBEZ.subtract(this.FVBZ)).compareTo(BigDecimal.valueOf(102)) === -1) {
          this.ANP = (this.ZVBEZ.subtract(this.FVBZ)).setScale(0, BigDecimal.ROUND_UP)
        } else {
          this.ANP = BigDecimal.valueOf(102)
        }
      }
    } else {
      this.FVBZ = BigDecimal.ZERO
      this.FVBZSO = BigDecimal.ZERO
    }
    if (this.STKL < 6) {
      if (this.ZRE4.compareTo(this.ZVBEZ) === 1) {
        if (this.ZRE4.subtract(this.ZVBEZ).compareTo(BigDecimal.valueOf(1230)) === -1) {
          this.ANP = this.ANP.add(this.ZRE4).subtract(this.ZVBEZ).setScale(0, BigDecimal.ROUND_UP)
        } else {
          this.ANP = this.ANP.add(BigDecimal.valueOf(1230))
        }
      }
    }
    this.KZTAB = 1
    if (this.STKL === 1) {
      this.SAP = BigDecimal.valueOf(36)
      this.KFB = (this.ZKF.multiply(BigDecimal.valueOf(9756))).setScale(0, BigDecimal.ROUND_DOWN)
    } else {
      if (this.STKL === 2) {
        this.EFA = BigDecimal.valueOf(4260)
        this.SAP = BigDecimal.valueOf(36)
        this.KFB = (this.ZKF.multiply(BigDecimal.valueOf(9756))).setScale(0, BigDecimal.ROUND_DOWN)
      } else {
        if (this.STKL === 3) {
          this.KZTAB = 2
          this.SAP = BigDecimal.valueOf(36)
          this.KFB = (this.ZKF.multiply(BigDecimal.valueOf(9756))).setScale(0, BigDecimal.ROUND_DOWN)
        } else {
          if (this.STKL === 4) {
            this.SAP = BigDecimal.valueOf(36)
            this.KFB = (this.ZKF.multiply(BigDecimal.valueOf(4878))).setScale(0, BigDecimal.ROUND_DOWN)
          } else {
            if (this.STKL === 5) {
              this.SAP = BigDecimal.valueOf(36)
              this.KFB = BigDecimal.ZERO
            } else {
              this.KFB = BigDecimal.ZERO
            }
          }
        }
      }
    }
    this.ZTABFB = (this.EFA.add(this.ANP).add(this.SAP).add(this.FVBZ)).setScale(2, BigDecimal.ROUND_DOWN)
  }

  private MLSTJAHR(): void {
    this.UPEVP()
    this.ZVE = this.ZRE4.subtract(this.ZTABFB).subtract(this.VSP)
    this.UPMLST()
  }

  private UPLSTLZZ(): void {
    this.JW = this.LSTJAHR.multiply(ZAHL100)
    this.UPANTEIL()
    this.LSTLZZ = this.ANTEIL1
  }

  private UPMLST(): void {
    if (this.ZVE.compareTo(ZAHL1) === -1) {
      this.ZVE = BigDecimal.ZERO
      this.X = BigDecimal.ZERO
    } else {
      this.X = (this.ZVE.divide(BigDecimal.valueOf(this.KZTAB))).setScale(0, BigDecimal.ROUND_DOWN)
    }
    if (this.STKL < 5) {
      this.UPTAB26()
    } else {
      this.MST5_6()
    }
  }

  private UPEVP(): void {
    if (this.KRV === 1) {
      this.VSPR = BigDecimal.ZERO
    } else {
      if (this.ZRE4VP.compareTo(this.BBGRVALV) === 1) {
        this.ZRE4VPR = this.BBGRVALV
      } else {
        this.ZRE4VPR = this.ZRE4VP
      }
      this.VSPR = (this.ZRE4VPR.multiply(this.RVSATZAN)).setScale(2, BigDecimal.ROUND_DOWN)
    }
    this.MVSPKVPV()
    if (this.ALV === 1) {
    } else {
      if (this.STKL === 6) {
      } else {
        this.MVSPHB()
      }
    }
  }

  private MVSPKVPV(): void {
    if (this.ZRE4VP.compareTo(this.BBGKVPV) === 1) {
      this.ZRE4VPR = this.BBGKVPV
    } else {
      this.ZRE4VPR = this.ZRE4VP
    }
    if (this.PKV > 0) {
      if (this.STKL === 6) {
        this.VSPKVPV = BigDecimal.ZERO
      } else {
        this.PKPVAGZJ = this.PKPVAGZ.multiply(ZAHL12).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
        this.VSPKVPV = this.PKPV.multiply(ZAHL12).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
        this.VSPKVPV = this.VSPKVPV.subtract(this.PKPVAGZJ)
        if (this.VSPKVPV.compareTo(BigDecimal.ZERO) === -1) {
          this.VSPKVPV = BigDecimal.ZERO
        }
      }
    } else {
      this.VSPKVPV = this.ZRE4VPR.multiply(this.KVSATZAN.add(this.PVSATZAN)).setScale(2, BigDecimal.ROUND_DOWN)
    }
    this.VSP = this.VSPKVPV.add(this.VSPR).setScale(0, BigDecimal.ROUND_UP)
  }

  private MVSPHB(): void {
    if (this.ZRE4VP.compareTo(this.BBGRVALV) === 1) {
      this.ZRE4VPR = this.BBGRVALV
    } else {
      this.ZRE4VPR = this.ZRE4VP
    }
    this.VSPALV = this.AVSATZAN.multiply(this.ZRE4VPR).setScale(2, BigDecimal.ROUND_DOWN)
    this.VSPHB = this.VSPALV.add(this.VSPKVPV).setScale(2, BigDecimal.ROUND_DOWN)
    if (this.VSPHB.compareTo(BigDecimal.valueOf(1900)) === 1) {
      this.VSPHB = BigDecimal.valueOf(1900)
    }
    this.VSPN = this.VSPR.add(this.VSPHB).setScale(0, BigDecimal.ROUND_UP)
    if (this.VSPN.compareTo(this.VSP) === 1) {
      this.VSP = this.VSPN
    }
  }

  private MST5_6(): void {
    this.ZZX = this.X
    if (this.ZZX.compareTo(this.W2STKL5) === 1) {
      this.ZX = this.W2STKL5
      this.UP5_6()
      if (this.ZZX.compareTo(this.W3STKL5) === 1) {
        this.ST = (this.ST.add((this.W3STKL5.subtract(this.W2STKL5)).multiply(BigDecimal.valueOf(0.42)))).setScale(0, BigDecimal.ROUND_DOWN)
        this.ST = (this.ST.add((this.ZZX.subtract(this.W3STKL5)).multiply(BigDecimal.valueOf(0.45)))).setScale(0, BigDecimal.ROUND_DOWN)
      } else {
        this.ST = (this.ST.add((this.ZZX.subtract(this.W2STKL5)).multiply(BigDecimal.valueOf(0.42)))).setScale(0, BigDecimal.ROUND_DOWN)
      }
    } else {
      this.ZX = this.ZZX
      this.UP5_6()
      if (this.ZZX.compareTo(this.W1STKL5) === 1) {
        this.VERGL = this.ST
        this.ZX = this.W1STKL5
        this.UP5_6()
        this.HOCH = (this.ST.add((this.ZZX.subtract(this.W1STKL5)).multiply(BigDecimal.valueOf(0.42)))).setScale(0, BigDecimal.ROUND_DOWN)
        if (this.HOCH.compareTo(this.VERGL) === -1) {
          this.ST = this.HOCH
        } else {
          this.ST = this.VERGL
        }
      }
    }
  }

  private UP5_6(): void {
    this.X = (this.ZX.multiply(BigDecimal.valueOf(1.25))).setScale(0, BigDecimal.ROUND_DOWN)
    this.UPTAB26()
    this.ST1 = this.ST
    this.X = (this.ZX.multiply(BigDecimal.valueOf(0.75))).setScale(0, BigDecimal.ROUND_DOWN)
    this.UPTAB26()
    this.ST2 = this.ST
    this.DIFF = (this.ST1.subtract(this.ST2)).multiply(ZAHL2)
    this.MIST = (this.ZX.multiply(BigDecimal.valueOf(0.14))).setScale(0, BigDecimal.ROUND_DOWN)
    if (this.MIST.compareTo(this.DIFF) === 1) {
      this.ST = this.MIST
    } else {
      this.ST = this.DIFF
    }
  }

  private MSOLZ(): void {
    this.SOLZFREI = (this.SOLZFREI.multiply(BigDecimal.valueOf(this.KZTAB)))
    if (this.JBMG.compareTo(this.SOLZFREI) === 1) {
      this.SOLZJ = (this.JBMG.multiply(BigDecimal.valueOf(5.5))).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
      this.SOLZMIN = (this.JBMG.subtract(this.SOLZFREI)).multiply(BigDecimal.valueOf(11.9)).divide(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
      if (this.SOLZMIN.compareTo(this.SOLZJ) === -1) {
        this.SOLZJ = this.SOLZMIN
      }
      this.JW = this.SOLZJ.multiply(ZAHL100).setScale(0, BigDecimal.ROUND_DOWN)
      this.UPANTEIL()
      this.SOLZLZZ = this.ANTEIL1
    } else {
      this.SOLZLZZ = BigDecimal.ZERO
    }
    if (this.R > 0) {
      this.JW = this.JBMG.multiply(ZAHL100)
      this.UPANTEIL()
      this.BK = this.ANTEIL1
    } else {
      this.BK = BigDecimal.ZERO
    }
  }

  private UPANTEIL(): void {
    if (this.LZZ === 1) {
      this.ANTEIL1 = this.JW
    } else {
      if (this.LZZ === 2) {
        this.ANTEIL1 = this.JW.divide(ZAHL12, 0, BigDecimal.ROUND_DOWN)
      } else {
        if (this.LZZ === 3) {
          this.ANTEIL1 = (this.JW.multiply(ZAHL7)).divide(ZAHL360, 0, BigDecimal.ROUND_DOWN)
        } else {
          this.ANTEIL1 = this.JW.divide(ZAHL360, 0, BigDecimal.ROUND_DOWN)
        }
      }
    }
  }

  private MSONST(): void {
    this.LZZ = 1
    if (this.ZMVB === 0) {
      this.ZMVB = 12
    }
    if (this.SONSTB.compareTo(BigDecimal.ZERO) === 0 && this.MBV.compareTo(BigDecimal.ZERO) === 0) {
      this.LSTSO = BigDecimal.ZERO
      this.STS = BigDecimal.ZERO
      this.SOLZS = BigDecimal.ZERO
      this.BKS = BigDecimal.ZERO
    } else {
      this.MOSONST()
      this.ZRE4J = ((this.JRE4.add(this.SONSTB)).divide(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
      this.ZVBEZJ = ((this.JVBEZ.add(this.VBS)).divide(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
      this.VBEZBSO = this.STERBE
      this.MRE4SONST()
      this.MLSTJAHR()
      this.WVFRBM = (this.ZVE.subtract(this.GFB)).multiply(ZAHL100).setScale(2, BigDecimal.ROUND_DOWN)
      if (this.WVFRBM.compareTo(BigDecimal.ZERO) === -1) {
        this.WVFRBM = BigDecimal.ZERO
      }
      this.LSTSO = this.ST.multiply(ZAHL100)
      this.STS = this.LSTSO.subtract(this.LSTOSO).multiply(BigDecimal.valueOf(this.f)).divide(ZAHL100, 0, BigDecimal.ROUND_DOWN).multiply(ZAHL100)
      this.STSMIN()
    }
  }

  private STSMIN(): void {
    if (this.STS.compareTo(BigDecimal.ZERO) === -1) {
      if (this.MBV.compareTo(BigDecimal.ZERO) === 0) {
      } else {
        this.LSTLZZ = this.LSTLZZ.add(this.STS)
        if (this.LSTLZZ.compareTo(BigDecimal.ZERO) === -1) {
          this.LSTLZZ = BigDecimal.ZERO
        }
        this.SOLZLZZ = this.SOLZLZZ.add(this.STS.multiply(BigDecimal.valueOf(5.5).divide(ZAHL100))).setScale(0, BigDecimal.ROUND_DOWN)
        if (this.SOLZLZZ.compareTo(BigDecimal.ZERO) === -1) {
          this.SOLZLZZ = BigDecimal.ZERO
        }
        this.BK = this.BK.add(this.STS)
        if (this.BK.compareTo(BigDecimal.ZERO) === -1) {
          this.BK = BigDecimal.ZERO
        }
      }
      this.STS = BigDecimal.ZERO
      this.SOLZS = BigDecimal.ZERO
    } else {
      this.MSOLZSTS()
    }
    if (this.R > 0) {
      this.BKS = this.STS
    } else {
      this.BKS = BigDecimal.ZERO
    }
  }

  private MSOLZSTS(): void {
    if (this.ZKF.compareTo(BigDecimal.ZERO) === 1) {
      this.SOLZSZVE = this.ZVE.subtract(this.KFB)
    } else {
      this.SOLZSZVE = this.ZVE
    }
    if (this.SOLZSZVE.compareTo(BigDecimal.ONE) === -1) {
      this.SOLZSZVE = BigDecimal.ZERO
      this.X = BigDecimal.ZERO
    } else {
      this.X = this.SOLZSZVE.divide(BigDecimal.valueOf(this.KZTAB), 0, BigDecimal.ROUND_DOWN)
    }
    if (this.STKL < 5) {
      this.UPTAB26()
    } else {
      this.MST5_6()
    }
    this.SOLZSBMG = this.ST.multiply(BigDecimal.valueOf(this.f)).setScale(0, BigDecimal.ROUND_DOWN)
    if (this.SOLZSBMG.compareTo(this.SOLZFREI) === 1) {
      this.SOLZS = this.STS.multiply(BigDecimal.valueOf(5.5)).divide(ZAHL100, 0, BigDecimal.ROUND_DOWN)
    } else {
      this.SOLZS = BigDecimal.ZERO
    }
  }

  private MOSONST(): void {
    this.ZRE4J = (this.JRE4.divide(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
    this.ZVBEZJ = (this.JVBEZ.divide(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
    this.JLFREIB = this.JFREIB.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
    this.JLHINZU = this.JHINZU.divide(ZAHL100, 2, BigDecimal.ROUND_DOWN)
    this.MRE4()
    this.MRE4ABZ()
    this.ZRE4VP = this.ZRE4VP.subtract(this.JRE4ENT.divide(ZAHL100))
    this.MZTABFB()
    this.VFRBS1 = ((this.ANP.add(this.FVB.add(this.FVBZ))).multiply(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
    this.MLSTJAHR()
    this.WVFRBO = ((this.ZVE.subtract(this.GFB)).multiply(ZAHL100)).setScale(2, BigDecimal.ROUND_DOWN)
    if (this.WVFRBO.compareTo(BigDecimal.ZERO) === -1) {
      this.WVFRBO = BigDecimal.ZERO
    }
    this.LSTOSO = this.ST.multiply(ZAHL100)
  }

  private MRE4SONST(): void {
    this.MRE4()
    this.FVB = this.FVBSO
    this.MRE4ABZ()
    this.ZRE4VP = this.ZRE4VP.add(this.MBV.divide(ZAHL100)).subtract(this.JRE4ENT.divide(ZAHL100)).subtract(this.SONSTENT.divide(ZAHL100))
    this.FVBZ = this.FVBZSO
    this.MZTABFB()
    this.VFRBS2 = ((((this.ANP.add(this.FVB).add(this.FVBZ))).multiply(ZAHL100))).subtract(this.VFRBS1)
  }

  private UPTAB26(): void {
    if (this.X.compareTo(this.GFB.add(ZAHL1)) === -1) {
      this.ST = BigDecimal.ZERO
    } else {
      if (this.X.compareTo(BigDecimal.valueOf(17800)) === -1) {
        this.Y = (this.X.subtract(this.GFB)).divide(ZAHL10000, 6, BigDecimal.ROUND_DOWN)
        this.RW = this.Y.multiply(BigDecimal.valueOf(914.51))
        this.RW = this.RW.add(BigDecimal.valueOf(1400))
        this.ST = (this.RW.multiply(this.Y)).setScale(0, BigDecimal.ROUND_DOWN)
      } else {
        if (this.X.compareTo(BigDecimal.valueOf(69879)) === -1) {
          this.Y = (this.X.subtract(BigDecimal.valueOf(17799))).divide(ZAHL10000, 6, BigDecimal.ROUND_DOWN)
          this.RW = this.Y.multiply(BigDecimal.valueOf(173.1))
          this.RW = this.RW.add(BigDecimal.valueOf(2397))
          this.RW = this.RW.multiply(this.Y)
          this.ST = (this.RW.add(BigDecimal.valueOf(1034.87))).setScale(0, BigDecimal.ROUND_DOWN)
        } else {
          if (this.X.compareTo(BigDecimal.valueOf(277826)) === -1) {
            this.ST = ((this.X.multiply(BigDecimal.valueOf(0.42))).subtract(BigDecimal.valueOf(11135.63))).setScale(0, BigDecimal.ROUND_DOWN)
          } else {
            this.ST = ((this.X.multiply(BigDecimal.valueOf(0.45))).subtract(BigDecimal.valueOf(19470.38))).setScale(0, BigDecimal.ROUND_DOWN)
          }
        }
      }
    }
    this.ST = this.ST.multiply(BigDecimal.valueOf(this.KZTAB))
  }
}
