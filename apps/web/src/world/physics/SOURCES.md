# OpenAthlete World physics: sources

Every number the simulation uses, where it comes from, and the test that holds
it. A value without a published source is listed as an **assumption** and is
always configurable.

## Power and speed

**Martin, Milliken, Cobb, McFadden & Coggan (1998)**, "Validation of a
mathematical model for road cycling power", _Journal of Applied Biomechanics_
14(3), 276–291, [doi:10.1123/jab.14.3.276](https://doi.org/10.1123/jab.14.3.276).
Predicted SRM power with R² = 0.97, standard error 2.7 W.

`cycling-model.ts` implements its equation 9. `physics.test.ts` reproduces the
paper's Appendix I term by term (aerodynamic 158.8 W, rolling 23.6 W,
bearings 1.4 W, potential 22.1 W, kinetic 2.3 W, total 213.3 W).

| Constant                 | Value                | Source                                                                        |
| ------------------------ | -------------------- | ----------------------------------------------------------------------------- |
| Drivetrain efficiency Ec | 0.97698              | Martin 1998, Results (SRM vs. Monark flywheel); Appendix I rounds it to 0.976 |
| Spoke drag area Fw       | 0.0044 m²            | Martin 1998, Appendix I                                                       |
| Wheel inertia I          | 0.14 kg·m²           | Martin 1998, eq. 8 ("approximately")                                          |
| Wheel radius r           | 0.311 m              | Martin 1998, Appendix I                                                       |
| Bearing friction         | V·(91 + 8.7V)·10⁻³ W | Martin 1998, eq. 7, from Dahn et al. (1991)                                   |
| Crr, smooth asphalt      | 0.0032               | Martin 1998: mean of Kyle (1988), 0.0027–0.0040 for 10 clinchers              |
| Gravity g                | 9.80665 m/s²         | Standard gravity (3rd CGPM, 1901)                                             |

### Integration (our choices, not the paper's)

The paper validates a power balance at riding speeds. `integrator.ts` writes it
as forces, `(m + I/r²)·dV/dt = Ec·P/V − F_resist(V)`, with semi-implicit Euler
steps of at most 50 ms (frame-rate independence is tested). Two numerical
choices keep it defined at a standstill:

- the propulsive force is `Ec·P / max(V, 1 m/s)`, finite as V → 0;
- rolling resistance and bearing friction only hold a stopped bike, the bike
  never rolls backwards.

Both only matter below 1 m/s (3.6 km/h); above it the model is Martin's.

## Air density

International Standard Atmosphere, troposphere (ISO 2533:1975, identical to
the U.S. Standard Atmosphere 1976 below 11 km): barometric formula and ideal
gas law, `air.ts`. Tested against the 1976 tables at 0, 1000, 2000 and 3000 m.

## Assumptions to replace with sources

| Value                    | Used    | Status                                                                                                                                                                                                        |
| ------------------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Default drag area, hoods | 0.32 m² | **Assumption.** Martin 1998 measured 0.255–0.269 m² in the time-trial position only. To source: a wind-tunnel value for the hoods/drops (Defraeye et al. 2010, _J. Biomech._ 43:1262, has upright/dropped/TT) |
| Default bike mass        | 8 kg    | **Assumption**, above the UCI minimum of 6.8 kg (UCI Regulations 1.3.019)                                                                                                                                     |
| Drafting                 | not yet | To implement from Blocken et al. (2018), _J. Wind Eng. Ind. Aerodyn._ 179:319 (peloton CFD and wind tunnel)                                                                                                   |

## Drafting

`dragFactor` (in `cycling-model.ts` and `integrator.ts`) scales the rider's
drag area by the shelter of the riders ahead; `ride/traffic.ts` sets it.

**Blocken, Defraeye, Koninckx, Carmeliet & Hespel (2013)**, "CFD simulations
of the aerodynamic drag of two drafting cyclists", _Computers & Fluids_ 71,
435–445, [doi:10.1016/j.compfluid.2012.11.012](https://doi.org/10.1016/j.compfluid.2012.11.012).
The trailing cyclist's drag fell by up to about 27 % right behind the leader,
less in other positions.

| Value                          | Used                          | Source                                                                                                        |
| ------------------------------ | ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Shelter right behind one rider | 27 % of the drag              | Blocken 2013 (its largest reduction)                                                                          |
| Fade with the gap              | e^−(wheel gap − 0.15 m)/2.6 m | **Assumption**: wheel gap = the gap between the riders' middles − 1.75 m (a bike); about 10 % left 2.5 m back |
| Fade sideways                  | gone at 0.9 m offset          | **Assumption**: a bike's width                                                                                |
| Each further rider in the line | half its own shelter          | **Assumption**                                                                                                |
| Most shelter                   | 35 %                          | **Assumption**: a small group, not deep in a peloton                                                          |

`traffic.test.ts` holds these.
