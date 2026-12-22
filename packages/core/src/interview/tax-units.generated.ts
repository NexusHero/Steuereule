// Generated from DTO x-money-unit metadata by pnpm --filter @steuereule/api openapi:spec.
export const taxUnits = {
  'advisor': {
    catalog: 'expectedPreviousValue newValue',
    cent: 'action.afterRefundEur action.beforeRefundEur action.deltaEur actions.afterRefundEur actions.beforeRefundEur actions.deltaEur calculation.amount from maxPath.afterRefundEur maxPath.beforeRefundEur maxPath.deltaEur notices.amounts openCards.amountEur paths.amountEur safePath.afterRefundEur safePath.beforeRefundEur safePath.deltaEur to',
    companions: 'companionExpectedValues companionFields',
    display: 'previousValue',
  },
  'arbeitsweg': {
    cent: 'accountFeesEur commuterAllowance inputs.accountFeesEur inputs.otherWorkExpensesEur inputs.professionalBodiesEur inputs.workEquipmentEur otherWorkExpensesEur professionalBodiesEur workEquipmentEur',
  },
  'belegabruf': {
    byKey: 'abweichungen.eingetragen abweichungen.gemeldet felder.wert',
  },
  'belege': {
    catalog: 'prior value',
  },
  'bescheid': {
    cent: 'amount appealOutcomeAmount deviations.assessment deviations.calculated deviations.difference diff.singleEffectsSum diff.totalRefundEffect fields.value followOnChain.difference ownDeviations.assessed ownDeviations.declared ownDeviations.difference ownDeviations.refundEffect positions.value rows.assessed rows.declared rows.difference value',
  },
  'bestaetigung': {
    catalog: 'value',
  },
  'ch-lohnausweis': {
    cent: 'foldStatus.anrechnung foldStatus.einnahmen foldStatus.vorsorgeaufwand items.amountEur',
    rappen: 'familienzulagenChf fields.value items.amountChf krankenkasseChf krankenkasseZusatzChf krankentaggeldArbeitgeberChf krankentaggeldChf nGre.familienzulagenChf nGre.krankenkasseZusatzChf nGre.krankentaggeldArbeitgeberChf nGre.krankentaggeldChf nGre.nbuvArbeitgeberChf nGre.pkArbeitgeberChf nGre.pkArbeitgeberGesamtChf nGre.pkArbeitnehmerChf nGre.steuerfreiesKrankentaggeldChf nGre.steuerfreiesUnfalltaggeldChf nbuvArbeitgeberChf pkArbeitgeberChf pkArbeitgeberGesamtChf pkArbeitnehmerChf saeule3aChf steuerfreiesKrankentaggeldChf steuerfreiesUnfalltaggeldChf value',
  },
  'cockpit': {
    cent: 'byPerson.a byPerson.b status.from status.sum status.to status.unconfirmedSum status.value',
  },
  'entwurf': {
    minor: 'payload',
  },
  'eulen-karten': {
    cent: 'cards.amountEur paths.amountEur',
  },
  'freischaltung': {
    minor: 'price.amountCents',
  },
  'fristen': {
    cent: 'lateFilingSurcharge.minimumRateEur',
  },
  'inhaber': {
    catalog: 'expectedPreviousValue newValue suggestedValue',
    cent: 'action.afterRefundEur action.beforeRefundEur action.deltaEur actions.afterRefundEur actions.beforeRefundEur actions.deltaEur avArbeitnehmer.value bruttoarbeitslohn.value calculation.amount existing.bruttoarbeitslohn existing.lohnsteuer existing.sozialversicherung kirchensteuer.value kirchensteuerEhegatte.value kvArbeitnehmer.value lohnsteuer.value maxPath.afterRefundEur maxPath.beforeRefundEur maxPath.deltaEur notices.amounts parsed.amountEur pvArbeitnehmer.value rvArbeitgeber.value rvArbeitnehmer.value safePath.afterRefundEur safePath.beforeRefundEur safePath.deltaEur solidaritaetszuschlag.value sozialversicherung.value stagedAction.afterRefundEur stagedAction.beforeRefundEur stagedAction.deltaEur zuschuesseKvPv.value zuschussPv.value',
    companions: 'companionExpectedValues companionFields',
    display: 'previousValue',
    minor: 'parsed.originalAmount',
    rappen: 'dailyBenefit.amountChf fields.value',
  },
  'interview': {
    catalog: 'value',
  },
  'kapital': {
    cent: 'certificates.kapitalertraege certificates.kapitalertragsteuer certificates.kirchensteuer certificates.solidaritaetszuschlag certificates.sparerPauschbetrag delta flatRateTax items.amount kapitalertraege.value kapitalertragsteuer.value kirchensteuer.value personal provenance.kapitalertraege provenance.remainingZvE provenance.remainingZvEFrom provenance.saversAllowance solidaritaetszuschlag.value sparerPauschbetrag.value status.anrechnung status.einnahmen status.vorsorgeaufwand uncertainty.upperLimit value',
  },
  'kinder': {
    cent: 'childBenefitSum differentialChildBenefitSum swissFamilyAllowanceSum totalAllowance',
    text_cent: 'careEur childBenefitClaimEur childcareEur healthBasicEur kinder.careEur kinder.childBenefitClaimEur kinder.childcareEur kinder.differentialChildBenefitEur kinder.healthBasicEur kinder.swissFamilyAllowanceEur kinder.totalClaimEur swissFamilyAllowanceEur',
  },
  'lohnsteuer-freibetrag': {
    cent: 'annual.from annual.to annualEur limitEur monthly.from monthly.to parts.childrenEur parts.disabilityEur parts.extraordinaryBurdensEur parts.negativeIncomeEur parts.specialExpensesEur parts.workExpensesEur perPerson.annualEur perPerson.monthlyEur testedEur',
  },
  'lstb': {
    cent: 'bruttoarbeitslohn bruttoarbeitslohn.value conflicts.bruttoarbeitslohn conflicts.lohnsteuer conflicts.sozialversicherung lines.avArbeitnehmer lines.kirchensteuer lines.kirchensteuerEhegatte lines.kvArbeitnehmer lines.pvArbeitnehmer lines.rvArbeitgeber lines.rvArbeitnehmer lines.solidaritaetszuschlag lines.zuschuesseKvPv lines.zuschussPv lohnsteuer lohnsteuer.value sozialversicherung sozialversicherung.value state.bruttoarbeitslohn state.lohnsteuer state.sozialversicherung value',
  },
  'lstb-kirchensteuer': {
    cent: 'kirchensteuer kirchensteuerEhegatte',
  },
  'lstb-zeilen': {
    cent: 'avArbeitnehmer kvArbeitnehmer pvArbeitnehmer rvArbeitgeber rvArbeitnehmer solidaritaetszuschlag sozialversicherung zuschuesseKvPv zuschussKv zuschussPv',
    minor: 'wageColumns',
  },
  'lstb-zuschuesse': {
    cent: 'zuschuesseKvPv zuschussKv',
  },
  'parse': {
    catalog: 'expectedPreviousValue newValue suggestedValue',
    cent: 'action.afterRefundEur action.beforeRefundEur action.deltaEur actions.afterRefundEur actions.beforeRefundEur actions.deltaEur avArbeitnehmer.value bruttoarbeitslohn.value calculation.amount existing.bruttoarbeitslohn existing.lohnsteuer existing.sozialversicherung kirchensteuer.value kirchensteuerEhegatte.value kvArbeitnehmer.value lohnsteuer.value maxPath.afterRefundEur maxPath.beforeRefundEur maxPath.deltaEur notices.amounts parsed.amountEur pvArbeitnehmer.value rvArbeitgeber.value rvArbeitnehmer.value safePath.afterRefundEur safePath.beforeRefundEur safePath.deltaEur solidaritaetszuschlag.value sozialversicherung.value stagedAction.afterRefundEur stagedAction.beforeRefundEur stagedAction.deltaEur zuschuesseKvPv.value zuschussPv.value',
    companions: 'companionExpectedValues companionFields',
    display: 'previousValue',
    minor: 'parsed.originalAmount',
    rappen: 'dailyBenefit.amountChf fields.value',
  },
  'rente': {
    cent: 'items.amount status.anrechnung status.einnahmen status.vorsorgeaufwand',
    field: 'alterBeiRentenbeginn.value jahresbetrag.value rentenbeginnJahr.value rentenfreibetrag.value value',
  },
  'selbststaendig': {
    cent: 'assessedListPriceEur bavSupportEur bookFinancing.debtChargesEur bookFinancing.rentImmovableEur bookFinancing.rentMovableEur businessProfitEur carryBack.intoSecondYearBeforeEur carryBack.intoYearBeforeEur carryBack.remainingEur churchTaxEur commute.allowanceEur commute.nonDeductibleEur commute.valueEur costsWithInputVatEur depreciationEur disposal.allowanceEur disposal.gainEur disposal.taxableGainEur disposalFacts.capitalAccountEur disposalFacts.costsEur disposalFacts.priceEur employeeSocialEur employerSocialEur facts.carriedBackEur facts.carriedForwardEur facts.roomEur figures.euServicesNetEur figures.inputVatEur figures.reverseChargeEuServicesNetEur figures.reverseChargeEuServicesReducedNetEur figures.reverseChargeOtherNetEur figures.reverseChargeOtherReducedNetEur figures.smallBusinessTurnoverEur figures.taxFreeWithDeductionEur figures.taxFreeWithoutDeductionEur financing.annuitiesEur financing.debtChargesEur financing.licencesEur financing.rentImmovableEur financing.rentMovableEur financing.rentMovableLowEmissionEur financing.silentPartnerSharesEur flat37bTaxEur flatChurchTaxEur flatWageTaxEur grossEur inputVatCorrections.correctionEur inputs.einheitswertEur inputs.lossCarriedForwardEur inputs.otherAdditionsEur inputs.otherDeductionsEur intraEuAcquisitionNetEur.reduced intraEuAcquisitionNetEur.standard intraEuAcquisitionNetEur.zero leasingEur lines.amountEur lines.countedEur lines.effectEur listPriceGrossEur lossFacts.carriedBackEur lossFacts.carriedForwardEur lossFacts.roomEur minijobCharges.totalEur outputVat.reduced outputVat.standard outputVat.zero partnershipShares.baseAmountEur partnershipShares.profitEur partnershipShares.tradeTaxEur periods.vatDueEur priorYearCarriedForwardEur priorYearLossRemainingEur priorYearProfitEur privateUseEur profit.expensesEur profit.incomeEur profit.nonDeductibleEur profit.profitBeforeIabEur profit.profitEur profitEur result.additionsEur result.allowanceEur result.balanceEur result.baseAmountEur result.deductionsEur result.inputVatCorrectionEur result.inputVatDeductibleEur result.lossRemainingEur result.lossUsedEur result.prepaymentsEur result.reverseChargeVatEur result.roundedTradeIncomeEur result.tradeIncomeBeforeLossEur result.tradeTaxEur result.vatOfYearEur retained.favouredEur retained.nextCarriedForwardEur retained.nonWithdrawnEur retained.recaptureBaseEur retained.recaptureEur retained.taxEur retainedFacts.carriedForwardEur retainedFacts.requestedEur retainedFacts.withdrawalsForRetainedTaxEur reverseChargeNetEur.reduced reverseChargeNetEur.standard reverseChargeNetEur.zero rows.goodsEur rows.servicesEur rules.carryBackCapEur rules.forwardBaseEur runs.employerChargesEur runs.grossEur runs.netEur runs.reimbursementEur runs.wageTaxEur smallBusiness.currentYearLimitEur smallBusiness.priorYearLimitEur smallBusiness.turnoverEur soliEur specialDepreciation.priorYearProfitEur specialPrepaymentEur taxableNetEur.reduced taxableNetEur.standard taxableNetEur.zero totalCostsEur totalEur tradeTaxInputs.einheitswertEur tradeTaxInputs.lossCarriedForwardEur tradeTaxInputs.otherAdditionsEur tradeTaxInputs.otherDeductionsEur vat.baseEur vat.freeOfVatEur vat.vatEur vatPeriodFacts.specialPrepaymentEur wageTaxEur year.carryBackDeductedEur year.carryForwardDeductedEur year.gdeAfterLossesEur year.newLossEur year.remainingCarryForwardEur',
    centMap: 'periods.kennzahlen',
    euroOrText: 'lines.value',
    minor: 'acquisitionCost acquisitionCostCents acquisitionInputVatCents balanceSheet.aktiva balanceSheet.passiva balanceSheet.profit balanceSheet.totalAktiva balanceSheet.totalPassiva closingBalances.amount equity.closing equity.deposits equity.opening equity.profit equity.withdrawals incomeStatement.positions incomeStatement.profit lines.amount proceedsCents records.acquisitionCost records.acquisitionInputVatCents rows.acquisitionCost rows.additions rows.closingBookValue rows.depreciation rows.disposals rows.openingBookValue specialDepreciation.byYear specialDepreciation.costReduction totals.acquisitionCost totals.additions totals.amountCents totals.ausgaben totals.byKey totals.closingBookValue totals.depreciation totals.disposals totals.einnahmen totals.nonDeductible totals.openingBookValue totals.ueberschuss transaction.amount vatCorrection.inputVatCents vatPrepaymentsCents',
    payrollMap: 'wageTaxReturns.kennzahlen',
  },
  'steuerklassenvergleich': {
    cent: 'annualTax.churchTax annualTax.incomeTax annualTax.solidaritySurcharge annualTax.total partnerA.churchTax partnerA.gross partnerA.net partnerA.socialContributions partnerA.solidaritySurcharge partnerA.wageTax partnerB.churchTax partnerB.gross partnerB.net partnerB.socialContributions partnerB.solidaritySurcharge partnerB.wageTax prefill.grossA prefill.grossB variants.settlement variants.withheldPerYear',
  },
  'steuerschaetzung': {
    cent: 'annualRent anrechnung business.gdeEur business.selfEmployedEur business.tradeEur churchTax.withheld due.from due.to incomeTax.from incomeTax.to losses.carryBackDeductedEur losses.carryForwardDeductedEur losses.gdeAfterLossesEur losses.newLossEur losses.remainingCarryForwardEur prepayments provision.from provision.to result.from result.to solidaritaetszuschlag.from solidaritaetszuschlag.to specialExpenses taxableIncome.from taxableIncome.to tradeTaxCredit.from tradeTaxCredit.to tradeTaxCreditBasis.totalIncomeEur tradeTaxCreditBasis.tradeIncomeEur tradeTaxCreditBasis.volumeEur werbungskosten',
  },
  'veranlagungsartenvergleich': {
    cent: 'delta joint provenance.zveA provenance.zveB single uncertainty.upperLimit',
  },
  'verlauf': {
    cent: 'A.pauschbetrag B.pauschbetrag absoluteRange.from absoluteRange.to acquisitionRelated.limitEur acquisitionRelated.roomLeftEur acquisitionRelated.withinWindowEur advantage.value allowanceHint.excess allowanceHint.taxSaved amount.value angesetzt.value appeals.amount backPayments.sum beide.pauschbetrag brutto.value class.lowerBoundEur class.upperBoundEur couples.jointSaving couples.jointTax couples.singleTax delta.absolute depreciation.annual diff.singleEffectsSum diff.totalRefundEffect diffs.declaredPrepayments erstattung.declared erstattung.difference estimateBeforeAssessment.from estimateBeforeAssessment.to favourableCheck.delta followOnChain.difference hints.average hints.grossWage hints.workExpenses incomeTax.value incomeTaxAssessed.sum items.currentAmount items.lastAmount jointSavingRange.from jointSavingRange.to kirchensteuer.value list.assessedRefund list.declaredRefund list.difference lohnsteuer.value netto.value nettoNachErstattung.value nextYear.declared openItems.refundDifference ownDeviations.assessed ownDeviations.declared ownDeviations.difference ownDeviations.refundEffect parts.arbeitsmittel parts.fahrtweg parts.homeoffice parts.sonstiges pension.allowance pensionRoom.cap pensionRoom.entered pensionRoom.room perHour.perHourEur perHour.savingEur positions.median positions.value prepayments.averageBackPayment properties.bookValue range.from range.to realNet.nominalEur realNet.realEur recognised.assessed recognised.declared recognised.difference refundsReceived.sum result.amount result.churchTaxEur result.extraEur result.grossEur result.incomeTaxEur result.netEur result.provisionDeductionEur result.socialEur result.soliEur result.taxAtNewTariff result.taxEur result.taxRaised rows.assessed rows.declared rows.difference saving.from saving.to solidaritaetszuschlag.value sozialversicherung.value steps.amountEur sum.from sum.to total.value waterfall.assessedTaxEur waterfall.enteredSavingEur waterfall.withoutReductionsEur whatIf.extraEur years.aboveAllowance years.allowanceLimit years.allowanceUsed years.amount years.assessed years.backPayment years.bookValueEnd years.creditedEur years.declared years.depreciation years.difference years.grossEur years.income years.prepayments years.refund years.refundEffect years.result years.taxablePart',
    percent: 'A.nettoQuote B.nettoQuote beide.nettoQuote delta.percentRange split.parts steuerquote.effective steuerquote.marginal',
    rappen: 'years.grossChf years.pensionChf years.socialChf years.withholdingTaxChf',
  },
  'vermietung': {
    cent: 'depreciation.amount erhaltungsaufwand.betrag facts.einnahmen facts.werbungskosten status.anrechnung status.depreciation status.einnahmen status.vorsorgeaufwand status.werbungskosten',
    field: 'anschaffungskosten.value baujahr.value mieteinnahmen.value value werbungskosten.value',
    text_cent: 'depreciationStatement properties.depreciationStatement properties.schuldzinsen properties.umlagen schuldzinsen umlagen',
  },
  'vorauszahlungen': {
    cent: 'amountsEur dates.fixedEur dates.proposedEur expectedTax.from expectedTax.to notice.amountsEur noticeTotalEur paidInInterviewEur proposal.differenceEur proposal.fixedEur proposal.targetEur reasons.amountEur replacePaidEur',
  },
  'vorschau': {
    cent: 'after.from after.to balance.from balance.to before.from before.to craftsmen.reductionEur craftsmen.roomEur craftsmen.spendForRoomEur evidence.amountEur incomeTax.from incomeTax.to levers.capEur levers.enteredEur levers.exampleEur levers.expensesEur levers.extraEur levers.gapEur levers.lumpSumEur levers.roomEur need.from need.to people.totalEur planning.includedEur planning.openEur planning.paidEur planning.savedEur result.from result.to saving.from saving.to services.reductionEur services.roomEur services.spendForRoomEur steps.alternativeEur steps.originalEur taxableIncome.from taxableIncome.to',
  },
} as const
