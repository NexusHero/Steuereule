// Aus dem Repo-Stamm nach pnpm install mit Node und dem tsx-Loader der API ausführen.
// Jahreskoeffizienten unabhängig aus den verlinkten amtlichen Fassungen von § 32a EStG.
// Die Erwartungswerte nutzen ganzzahlige Brüche (BigInt), keine Tarifparameter aus der App.
import {incomeTax, splittingTariff, solidaritySurcharge} from '../../packages/tarif/src/tarif.ts'
import {childBenefitForComparison,claimMonths} from '../../packages/core/src/domains/children.ts'
import {childcareDeductionEur} from '../../packages/core/src/domains/childcare.ts'
import {checkRentalRepairs} from '../../packages/core/src/domains/rental-repairs.ts'
import {checkSmallBusiness,smallBusinessCutoff} from '../../packages/core/src/domains/business-taxes.ts'
import {crossBorderStatus,swissTreatyStatus} from '../../packages/core/src/domains/cross-border.ts'
import {privateSalesWithinLimit,checkPrivateSale} from '../../packages/core/src/domains/private-sales.ts'
import {calculateExtraordinaryBurden} from '../../packages/core/src/domains/extraordinary-burdens.ts'
import {calculateHouseholdServicesReduction} from '../../packages/core/src/domains/household-services.ts'
import {commuteAllowance} from '../../packages/core/src/domains/business/profit.ts'
import {taxEstimateEmployee,homeOfficeAllowance} from '../../packages/core/src/engine/tax-estimate.ts'

import {pensionAsCoreLineItem,pensionAllowance} from '../../packages/core/src/domains/pension.ts'
import {estimateTradeTax} from '../../packages/core/src/domains/business-taxes.ts'
import {noticeReceivedOn,appealDeadlineEnd} from '../../packages/core/src/domains/assessment.ts'
import {computeGiftTax} from '../../packages/core/src/domains/gift-tax.ts'
import {TOOL_ARG_SCHEMAS} from '../../apps/api/src/ki/advisor-tools.ts'
const start={year:2025,priorYearTurnoverEur:0,currentYearTurnoverEur:30000,founding:{monthsActive:4}}
const pension={kind:'GesetzlicheRente',jahresbetrag:{kind:'erfasst',value:24000},rentenbeginnJahr:{kind:'erfasst',value:2020},alterBeiRentenbeginn:{kind:'offen'}}
const bands = {
  2022:[10347,14926,58596,108867,20643,86932,933645,1767120],
  2023:[10908,15999,62809,97918,19259,96653,997298,1830773],
  2024:[11784,17005,66760,95480,18119,99121,1063631,1897106],
  2025:[12096,17443,68480,93230,17664,101513,1091192,1924667],
  2026:[12348,17799,69878,91451,17310,103487,1113563,1947038],
}
function statutory(x,[g,b,c,p,q,r,s,t]) {
  if(x<=g) return 0
  if(x>c) return Math.floor((x<=277825 ? 42*x-s : 45*x-t)/100)
  const d=BigInt(x-(x<=b?g:b))
  return Number((x<=b ? BigInt(p)*d*d+1400000000n*d : BigInt(q)*d*d+2397000000n*d+BigInt(r)*100000000n)/10000000000n)
}
for (const [key,coeff] of Object.entries(bands)) {
  const year=Number(key)
  let diff=0
  const examples=[]
  for(let x=0;x<=300000;x++){
    const expected=statutory(x,coeff)
    if(incomeTax(x,year)!==expected || splittingTariff(2*x+1,0,year)!==2*expected){
      diff++
      if(examples.length<3)examples.push([x,expected,incomeTax(x,year)])
    }
  }
  console.log({year,diff,examples,at48000:incomeTax(48000,year)})
}
const ch=days=>crossBorderStatus('Deutschland',days)
const repairs=netEur=>checkRentalRepairs({buildingCostEur:100000,acquiredOn:'2024-01-15',repairs:[{doneOn:'2025-01-15',netEur}]}).exceeds
const small=turnover=>checkSmallBusiness({year:2025,founding:{monthsActive:4},priorYearTurnoverEur:0,currentYearTurnoverEur:turnover}).eligible
const estimate=donations=>taxEstimateEmployee({year:2025,bruttoarbeitslohn:51230,lohnsteuer:9000,sozialversicherung:0,commuterAllowance:0,otherIncomeRelatedExpenses:0,donations,selfPaidKvPv:0,soliWithheldEur:0}).result
console.log(JSON.stringify({
  foundingCore:checkSmallBusiness(start), foundingTool:checkSmallBusiness(TOOL_ARG_SCHEMAS.check_small_business.parse(start)),
  pensionEstimate:pensionAsCoreLineItem({...pension,rentenfreibetrag:{kind:'erfasst',value:4000}},2025)?.amount,
  pensionWithoutNotice:pensionAsCoreLineItem(pension,2025),pensionAdjusted:24000-pensionAllowance(20000,80),
  owedTrade:estimateTradeTax({year:2025,personalCompany:true,profitEur:60000,multiplierPercent:400}),
  gift:computeGiftTax({relation:"spouse",onDeath:true,valueEur:750000,survivorBenefitsCapitalEur:100000}),
  received:noticeReceivedOn("2025-03-05"), appeal:appealDeadlineEnd("2025-03-05"),
  dailyUse:checkPrivateSale({kind:"daily_use",acquiredOn:"2025-01-02",soldOn:"2025-04-04"}),
  soli:[20350,20351,21000,50000].map(base=>solidaritySurcharge(base,20350)),
  child2022:childBenefitForComparison('2015-03-05',2022),
  adultMonths:claimMonths('1995-01-01',2025),
  childcare:[2024,2025].map(year=>childcareDeductionEur(year,6500,'2020-04-04')),
  turns14:childcareDeductionEur(2025,3000,'2011-02-01'),
  household:calculateHouseholdServicesReduction({year:2025,craftsmenEur:350,servicesEur:22000,minijobEur:3000}),
  burden:calculateExtraordinaryBurden({year:2025,filing:'einzel',childrenCount:0,gdeEur:60000,expensesEur:5000}),
  home:[2022,2025].map(year=>homeOfficeAllowance(year,210)),
  commute:[2025,2026].map(year=>commuteAllowance(year,30,200)),
  ch:[36,37,60,61].map(ch),
  ch2026:[[39,36],[40,36],[40,37]].map(([roundTrips,days])=>swissTreatyStatus('Deutschland',days,{year:2026,agreedDays:200,nonReturnLimit:36,roundTrips})),
  founding:[25000,25001].map(small),
  cutoff:smallBusinessCutoff({year:2025,founding:false,supplies:[{date:'2025-04-01',netEur:100000},{date:'2025-07-05',netEur:1}]}),
  privateSale:[999,1000].map(x=>privateSalesWithinLimit(x,2025)),
  crypto:checkPrivateSale({kind:'crypto',acquiredOn:'2024-03-10',soldOn:'2025-03-10'}),
  repairs:[15000,15000.01,15001].map(repairs),
  donations:[10000,16000].map(estimate),
},null,1))


// Minimale Eingaben für die geprüften Pfade von refundBaseline und applyCandidateToDigest
import {simulateAdvisorFieldDelta} from '../../packages/core/src/interview/advisor-simulation.ts'
const digest={
  taxYear:2025, filingStatus:'einzel',
  lstbPersonA:{grossWageEur:65000,wageTaxEur:12500,socialSecurityEur:12000},
  crossBorder:{isCrossBorderCh:false},
  commuteAndWorkdays:{workdays:220,homeOfficeAnswer:'Nie',homeOfficeDays:0,distanceKm:20},
  catalogExpenses:{hasTraining:false,donationsEur:null,riesterEur:null,doubleHouseholdRentEur:null,selfPaidKvPvEur:null,relocationCostsEur:null},
  childrenCount:0,rentalObjectsCount:0,capitalGainEur:null,priorYearComparison:{donationsEur:null}
}
const effect=(key,n)=>simulateAdvisorFieldDelta(digest,'interview',key,String(n))
console.log(JSON.stringify({
  monthlyRent:effect('dhf-miete',800),
  annualEquivalentAsControl:effect('dhf-miete',9600),
  riester:[2100,3000].map(n=>effect('riester-betrag',n)),
  ordinaryDonation:effect('spenden-betrag',3000)
},null,1))
