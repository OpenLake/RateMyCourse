# Planner Data Extraction Report

## Summary
- **Slots**: 24 slot letters extracted from `common_time_table.pdf`.
- **Curriculum**: 7 BTech branches extracted from `courses_of_study.pdf` (Oct 2026, 2023 batch onwards).
- **Courses**: 402 courses extracted from Course Contents.
- **Manual prerequisites** (unparseable free text): 6 courses.
- **Rules**: 9 rules (`ug_manual.pdf` present: `False`).

## Normalization & Source Ambiguities
- Curriculum DSAI Sem 6 (p.24): normalized `DSP353` -> `DSL353`
- Curriculum MSME Sem 6 (p.30): normalized `UGP301` -> `UGQ301`

## Manual Prerequisites (Flagged for Human Check)
- `DSL608` (p.103): `Either CSL304 or CS550/DSL501 and MAL403 or equivalent`
- `ECL573` (p.132): `Basics of Signals & Probability.`
- `MEL304` (p.181): `MAL100-Mathematics-I, MAL101-Mathematics-II`
- `MEP376` (p.183): `MEL232, ME334 - concurrent`
- `MEL416` (p.184): `Thermodynamics (MEL211)`
- `PHL603` (p.204): `PHL501-Classical Mechanics, PHL502-Quantum Mechanics, PHL505-`

## Cross-Check with Local `List of courses V.1.pdf`
- Parsed **228** rows from local `List of courses V.1.pdf`.
- Courses in List of Courses not found in `courses_of_study.pdf` (40):
  - `NCN100` (Practices for Comprehensive Wellbeing, BTech All)
  - `NCN101` (NATIONAL SERVICE SCHEME, BTech All)
  - `NCN102` (National Sports Organization, BTech All)
  - `UGQ301` (Interdisciplinary UG Project, BTech All)
  - `BML516` (Proteins, Prteostasis and Proteomics *,  BSBM)
  - `BML604` (Research Methodology and Biostatistics *,  BSBM)
  - `BMP601` (Biomedical Devices Lab, MTech BSBM/BMD)
  - `CSL522` (Applied Algorithms for Sustainable Systems,  CSE/DSAI)
  - `CYL020` (Chemistry-II, Prep CY)
  - `CYP021` (Chemistry Lab-II, Prep CY)
  - `CYT699` (MSc Thesis, MSc CY)
  - `DSV501` (AI for Forensics and Biometrics,  DSAI)
  - `ECL532` (MOS Device Physics,  ECE)
  - `ECL611` (Advance Antenna Engineering,  ECE)
  - `ECP306` (Device Fabrication and VLSI Lab, BTech ECE)
  - `ECT499` (Btech Thesis (Honours), Btech ECE)
  - `ECL531` (Integrated Circuit Technology, MTech ECE - MV)
  - `EE371` (Independent Project, BTech EE)
  - `EEL206/EE208` (Electrical Machines-I, BTech EE)
  - `EEL510` (Advanced Analog & Mixed Signal,  EE)
  - `EEL622/EE574` (Power Quality, MTech EE)
  - `EEL625` (Digital Image Processing,  EE)
  - `EEL701` (Power Supply Systems,  EE)
  - `EEQ401` (Minor Project, BTech EE)
  - `EVL 506/EV508` (Energy Storage Technologies, MTech EVT&EE&CY)
  - `LAL020` (English-II, Preparatory LA)
  - `LAL200/LA321` (Macroeconomics, BTech LA)
  - `LAL229` (Indian Literature in Translation, BTech LA)
  - `LAL244/LA324` (Leadership: An Organizational Behaviour Perspective, BTech LA)
  - `LAL715` (Foundational Theories in Memory Studies, PhD LA)
  - ... and 10 more
- L-T-P differences between `courses_of_study.pdf` and `List of courses V.1.pdf` (6):
  - `CYL612`: Courses of Study `2-0-2` vs List `3-0-2`
  - `DSL353`: Courses of Study `2-0-2` vs List `3-0-0`
  - `ECP212`: Courses of Study `3-0-0` vs List `0-0-3`
  - `MEL212`: Courses of Study `3-0-1` vs List `3-1-0`
  - `MEL304`: Courses of Study `3-0-1` vs List `3-0-0`
  - `MEP376`: Courses of Study `0-0-3` vs List `0-0-2`

### Section 9 Clash Verification against `List of courses V.1.pdf` + `common_time_table.pdf`
- **CSE Sem 4**: No clash
- **CSE Sem 6**: CLASH -> Tue P4 (11:30): CSL351 & CSP352
- **DSAI Sem 4**: CLASH -> Wed P3 (10:30): CSL251 & DSL253
- **DSAI Sem 6 (CSP352 vs DSL353)**: CLASH -> Thu P3 (10:30): CSP352 & DSL353
- **DSAI Sem 6 (DSL353 vs DSP352)**: CLASH -> Mon P3 (10:30): DSL353 & DSP352
- **MT Sem 6 (MEL334 vs MTP302)**: CLASH -> Tue P8 (16:30): MEL334 & MTP302
