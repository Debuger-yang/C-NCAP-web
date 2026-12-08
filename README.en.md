# Vehicle Lighting Calculator

[简体中文](README.md)

Evaluate vehicle headlamps against C-NCAP 2024, C-NCAP 2027, C-IASI 2026, or an automaker's lighting targets. The React application reads IES photometric files and project data in the browser. You can save a project for another session and export the evaluation to Excel or JSON.

## Run locally

From the directory containing `package.json`, install the dependencies, run the tests, and build the site. The project has been tested with Node.js 24 and npm 11.

```sh
npm ci
npm test
npm run build
```

The optional B30X regression test compares results with the desktop calculator. To include it, set `B30X_DIR` to the directory containing the four original B30X IES files before running `npm test`.

To preview the result with Python, run the following command and open [the local calculator](http://127.0.0.1:8080/).

```sh
python -m http.server 8080 --bind 127.0.0.1 --directory dist
```

For a single HTML file that a colleague can open offline, run `npm run build -- ../vehicle-lighting.html`. After a build, you can also open the source directory's `index.html` directly.

## Run an evaluation

The interface is in Chinese. Start with **评价版本** (evaluation version). The version determines which inputs the calculator accepts.

| Evaluation | Inputs |
| --- | --- |
| C-NCAP 2024 or 2027 | Select the beam configuration under **灯光模式**. Assign each left and right Type A IES file to its lamp and, for an adaptive driving beam (ADB), its test scenario. Enter the vehicle's lamp positions and aiming angles. |
| C-IASI 2026 | Assign left/right IES files to simulate visibility and low-beam glare, or enter road-test measurements. Enter equipment and response-test records separately. |
| Automaker standards (**车企企标**) | Choose the automaker's worksheet, assign the low- and high-beam files, and enter the measurement conditions required for that worksheet. |

Click **计算评分** (calculate). Select a row in **分项明细** (item details) to see its result and basis. Use **导出结果** to export the report. Use **保存项目** to keep the inputs for recalculation.

### Lamp mounting coordinates

In **安装坐标** (mounting coordinates), X points forward, Y to the vehicle's left, and Z up. Positions are in metres. For a symmetric 1.50 m lamp spacing, enter Y = +0.75 m for the left lamp and −0.75 m for the right. C-IASI places the origin on the ground below the centre of the vehicle's front edge, so a lamp behind that edge has a negative X. Positive aiming angles point right for yaw and up for pitch.

Project JSON files and exported reports use the engine's original lamp fields. A position (X, Y, Z) in the interface corresponds to `x_m = −Y`, `y_m = X`, and `z_m = Z` in the file. Opening an existing project converts the display automatically and preserves each lamp's IES assignment.

## C-NCAP scoring

### 2024 glare

For the base low beam, assign the left and right IES files under **基础近光** and leave the glare assessment on automatic. For vehicles with ADB, the **对向 50 m** scenario also uses its own pair of IES files.

The calculator integrates luminous flux on a vertical plane 50 m ahead of the vehicle using Figure 3-68 of the 2024 rules, section 3.2.2.2.4.4. Item details show the weighted flux, each cell with weight 1 and their sum, and the difference between coarse and fine integration. The penalty uses unrounded values. An ADB oncoming flux above 0.30 lm incurs a 0.4-point deduction.

The base low-beam result is flagged for review if the flux is exactly 0.260 lm, the choice of grid partition changes the outcome, the numerical uncertainty spans a threshold, or the photometry has insufficient coverage. An explicit assessment, including zero or pending, takes priority. With neither an IES pair nor an assessment, the 2024 template supplies a labelled default of zero. IES results are engineering estimates. Appendix M.1.9.3.8 specifies the acquisition conditions for formal testing.

### 2027 ADB visibility

The calculator estimates straight-road and curved-road guidance distances at road level and left-side pedestrian visibility at 0.25 m. If both scans of a measurement line stay below the threshold throughout the available photometry, the **PPT** column can use 0 m for that contribution. The corresponding **规程** (protocol) result stays pending. Item details show distances for the six scenarios and how often 0 m was used. Under **实测值** (measured values), you can enter a measured distance for an individual scenario and metric.

### 2027 glare and other adjustments

Under **加扣分** (bonuses and deductions), the base low beam and the ADB 50 m oncoming scenario each accept an automatic IES estimate, a known weighted-flux range, or a measured flux. For the light-emitting area of the front position lamp, select **≤60 cm²** or **>60 cm²**, or enter the measured area. When the area is blank, the calculator checks both bands and assigns the deduction if they agree. For example, a base low-beam flux of 0.085375 lm on a vehicle without ADB incurs a 1.000-point deduction in both bands. If numerical uncertainty crosses a penalty threshold, the item details indicate which evidence is needed.

Appendix S ranges are also available for horizontal and vertical cutoff deviations, thermal drift, cutoff sharpness, ADB activation distance, response time, and single-target masking width. Reports retain the selected range. Beam distances and widths use IES estimates or measured values in metres.

## C-IASI 2026 headlamps

This implementation follows pages 28–33 of the **8 April 2026 preliminary review presentation**. The headlamp assessment allocates 10 points to low-beam visibility, 5 to high-beam visibility, and 2 to advanced headlamps, for a maximum of 17 points before low-beam glare deductions.

Assign left and right Type A IES files with their mounting coordinates and aim. Select combined high beam if the files include low beam. With high-only files, the simulator adds the assigned low beams. The simulation uses fixed aim and zero body roll on a straight approach and four curves (150 m and 250 m radii). It estimates six continuous 5 lx visibility distances per beam and five low-beam glare results. Glare uses the 5–10 m peak and cumulative exposure over the rest of the approach. Unresolved items include a reason.

Valid road-test inputs take precedence for each item. Glare accepts a maximum excess percentage (`25` means 25%) or a complete series of illuminance readings paired with their limits. The report identifies each value's source. Advanced headlamp items use vehicle equipment and response-test records.

If inputs are missing, the results show the subtotal for assessed items. Page 30 allows individual glare deductions totalling 6 points, while the summary on page 33 lists 3.6 points. If the combined deduction exceeds 3.6, the calculator displays the individual results and leaves the overall score pending clarification.

## Automaker standards

The 12 worksheets from `车企企标汇总.xlsx` use manufacturer-specific targets, mandatory and recommended limits, grades, or light-source categories. Select a result to see its source cell and margin against each limit. Excel and JSON exports include the targets and the decision for each item.

Enter available measurements under **实测值**. For supported items left blank, the calculator uses the assigned IES files. Under **测量条件** (measurement conditions), specify any required measurement plane, lane coordinates, width direction, or search area. Each worksheet keeps its own measurements and conditions. Lamp positions and IES assignments are shared across the project. When reproducing the two Changan examples, use the full left-to-right lamp spacing specified for each example, 1.50 m and 1.57 m respectively.

## Deploy to a web server

Upload the **contents of `dist/`** or extract the release ZIP into the site's directory. Keep `index.html` and `assets/` at the same level. Nginx, Apache, IIS, or another static web server can serve the build. Node.js and Python are only used for local tooling.

For example, to serve the app at `/lighting/`, configure that URL to serve the directory containing `index.html`. The browser then loads the app, stylesheet, and calculation worker from `/lighting/assets/`. To verify the deployment, open `/lighting/`, import a test project, and run an evaluation.

On updates, publish the new assets before replacing `index.html`. Keep the previous hashed assets available while existing tabs may still request them. Serve the app over HTTPS if exported records need SHA-256 hashes for the IES files. Hashing uses the browser's Web Crypto API.

## Source layout

| Component | Location |
| --- | --- |
| React workbench and styles | [App.jsx](src/App.jsx), [style.css](src/style.css) |
| Lamp inputs, geometry, result tables, and file actions | [src/ui/](src/ui/) |
| IES parsing, photometry, and scoring rules | [src/engine/](src/engine/) |
| Project files and calculation scheduling | [project.js](src/project.js), [calculation-session.js](src/calculation-session.js) |
| Version comparison and report export | [src/reports/](src/reports/) |
| Regression tests | [tests/](tests/) |
