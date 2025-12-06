import React, { useState } from 'react';
import { Plus, Trash2, Calculator, Settings, List, CheckCircle, TrendingUp } from 'lucide-react';
// 1. IMPORTACIONES PARA GRAFICAR
import {
  Chart as ChartJS,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend
} from 'chart.js';
import { Scatter } from 'react-chartjs-2';

// Registrar componentes de Chart.js
ChartJS.register(LinearScale, PointElement, LineElement, Tooltip, Legend);

// --- MOTOR MATEMÁTICO PURO (PARA ANÁLISIS DE SENSIBILIDAD) ---
// Esta función corre el Simplex "en silencio" para calcular escenarios alternativos (Precios Sombra)
const runSimplexLogic = (numVars, objective, constraints, optimization) => {
    // 1. Filtrar
    const activeConstraints = constraints.filter(c => {
        const rhs = parseFloat(c.rhs) || 0;
        if (Math.abs(rhs) < 1e-6 && c.operator === '>=') return false;
        return true;
    });

    const numConstraints = activeConstraints.length;
    
    // Configuración
    const M = 100000;
    let isMinimization = optimization === 'minimizar';
    let objCoeffs = objective.map(v => parseFloat(v) || 0);
    if (isMinimization) objCoeffs = objCoeffs.map(c => -c);

    // Definir Columnas
    let colIndex = numVars;
    let totalCols = numVars;
    // Pre-calcular tamaño total
    activeConstraints.forEach(c => {
        if (c.operator === '<=') totalCols++;
        else if (c.operator === '>=') totalCols += 2; // -s +a
        else if (c.operator === '=') totalCols++;     // +a
    });
    totalCols++; // RHS

    // Construir Tablero
    const tableau = [];
    let currentSlack = numVars;
    const rowInfo = [];

    activeConstraints.forEach((c) => {
        const row = Array(totalCols).fill(0);
        c.coefficients.forEach((val, idx) => row[idx] = parseFloat(val) || 0);
        
        const info = { a: null }; // Rastrear artificiales
        if (c.operator === '<=') {
            row[currentSlack++] = 1;
        } else if (c.operator === '>=') {
            row[currentSlack++] = -1;
            row[currentSlack] = 1;
            info.a = currentSlack;
            currentSlack++;
        } else if (c.operator === '=') {
            row[currentSlack] = 1;
            info.a = currentSlack;
            currentSlack++;
        }
        rowInfo.push(info);
        row[totalCols - 1] = parseFloat(c.rhs) || 0;
        tableau.push(row);
    });

    // Fila Z
    const zRow = Array(totalCols).fill(0);
    objCoeffs.forEach((val, i) => zRow[i] = -val);
    
    // Penalización Big M en Z
    rowInfo.forEach(({ a }) => {
        if (a !== null) {
            zRow[a] = M;
            // Barrido inicial para hacer 0 la base
            rowInfo.forEach((info, rIdx) => {
                if (info.a === a) {
                    for(let j=0; j<totalCols; j++) zRow[j] -= M * tableau[rIdx][j];
                }
            });
        }
    });
    tableau.push(zRow);

    // Iterar
    let iteration = 0;
    let status = "OPTIMAL";
    while (iteration < 100) {
        iteration++;
        const lastRow = tableau[tableau.length - 1];
        let minValue = -1e-9;
        let pivotCol = -1;
        for (let j = 0; j < totalCols - 1; j++) {
            if (lastRow[j] < minValue) { minValue = lastRow[j]; pivotCol = j; }
        }
        if (pivotCol === -1) break;

        let pivotRow = -1;
        let minRatio = Infinity;
        for (let i = 0; i < numConstraints; i++) {
            const val = tableau[i][pivotCol];
            const rhs = tableau[i][totalCols - 1];
            if (val > 1e-9) {
                const ratio = rhs / val;
                if (ratio < minRatio) { minRatio = ratio; pivotRow = i; }
            }
        }
        if (pivotRow === -1) { status = "UNBOUNDED"; break; }

        const pivotVal = tableau[pivotRow][pivotCol];
        for (let j = 0; j < totalCols; j++) tableau[pivotRow][j] /= pivotVal;
        for (let i = 0; i < tableau.length; i++) {
            if (i !== pivotRow) {
                const factor = tableau[i][pivotCol];
                for (let j = 0; j < totalCols; j++) tableau[i][j] -= factor * tableau[pivotRow][j];
            }
        }
    }

    // Extraer Resultados
    const finalVars = Array(numVars).fill(0);
    for(let j=0; j<numVars; j++) {
        let isBasic = true;
        let rowOne = -1;
        for(let i=0; i<numConstraints; i++) {
            if (Math.abs(tableau[i][j] - 1) < 1e-5) {
                if (rowOne === -1) rowOne = i;
                else isBasic = false;
            } else if (Math.abs(tableau[i][j]) > 1e-5) isBasic = false;
        }
        if (isBasic && rowOne !== -1) finalVars[j] = tableau[rowOne][totalCols-1];
    }

    let zFinal = tableau[tableau.length - 1][totalCols - 1];
    if (isMinimization) zFinal = -zFinal;

    return { variables: finalVars, z: zFinal, status };
};

export default function LinearProgrammingSolver() {
  const [method, setMethod] = useState('simplex');
  const [variables, setVariables] = useState(2);
  const [optimization, setOptimization] = useState('maximizar');
  const [showStepByStep, setShowStepByStep] = useState(true); 
  
  // NUEVO: Estado para Análisis de Sensibilidad
  const [showSensitivity, setShowSensitivity] = useState(false);

  const [objective, setObjective] = useState(['', '']);
  const [constraints, setConstraints] = useState([
    { coefficients: ['', ''], operator: '<=', rhs: '' }
  ]);
  const [solution, setSolution] = useState(null);
  const [steps, setSteps] = useState([]);
  const [graphData, setGraphData] = useState(null);

  // --- MANEJADORES ---
  const handleVariablesChange = (num) => {
    const val = num < 1 ? 1 : num;
    setVariables(val);
    if (val > 2 && method === 'grafico') {
      setMethod('simplex');
    }
    setObjective(Array(val).fill(''));
    setConstraints(constraints.map(c => ({
      ...c,
      coefficients: Array(val).fill('')
    })));
  };

  const addConstraint = () => {
    setConstraints([...constraints, {
      coefficients: Array(variables).fill(''),
      operator: '<=',
      rhs: ''
    }]);
  };

  const removeConstraint = (index) => {
    setConstraints(constraints.filter((_, i) => i !== index));
  };

  const updateObjective = (index, value) => {
    const newObjective = [...objective];
    newObjective[index] = value;
    setObjective(newObjective);
  };

  const updateConstraint = (cIndex, field, value, vIndex = null) => {
    const newConstraints = [...constraints];
    if (field === 'coefficient') {
      newConstraints[cIndex].coefficients[vIndex] = value;
    } else {
      newConstraints[cIndex][field] = value;
    }
    setConstraints(newConstraints);
  };

  // --- FORMATO ---
  const formatTableau = (tableau, headers) => {
    const cw = 12; // ANCHO FIJO DE COLUMNA (Column Width)
    let output = "\n";
    
    // 1. Encabezados
    // Espacio para la etiqueta de fila (ej "R1") + Pipe separador
    output += " ".repeat(5) + "|"; 
    output += headers.map(h => h.padStart(cw)).join("|") + "|\n";
    
    // 2. Línea divisoria
    const totalLineLen = 5 + 1 + (headers.length * (cw + 1)) + 1;
    output += "-".repeat(totalLineLen) + "\n";
    
    // 3. Filas de datos
    tableau.forEach((row, i) => {
      // Etiqueta de fila
      const label = i === tableau.length - 1 ? "Z" : `R${i + 1}`;
      output += label.padEnd(5) + "|"; // Relleno a la derecha para alinear verticalmente

      output += row.map(val => {
          let textVal = "";
          // Manejo especial para M
          if (Math.abs(val) >= 90000) { 
             textVal = val > 0 ? "M" : "-M";
          } else {
             textVal = val.toFixed(2);
          }
          // Relleno estricto a la izquierda con el ancho fijo
          return textVal.padStart(cw);
      }).join("|") + "|\n";
    });
    return output;
  };

  // --- SIMPLEX (VISUAL) ---
  const solveSimplex = () => {
    const stepsLog = [];
    stepsLog.push("=== MÉTODO SIMPLEX (GRAN M) ===\n");
    
    // Filtro
    const activeConstraints = constraints.filter(c => {
        const rhs = parseFloat(c.rhs) || 0;
        if (Math.abs(rhs) < 1e-6 && c.operator === '>=') return false;
        return true;
    });

    const numConstraints = activeConstraints.length;
    const numVars = variables;
    const M = 100000;
    
    let isMinimization = optimization === 'minimizar';
    let objCoeffs = objective.map(v => parseFloat(v) || 0);
    if (isMinimization) {
        stepsLog.push("Objetivo: Minimizar Z -> Se convierte a Maximizar (-Z)");
        objCoeffs = objCoeffs.map(c => -c);
    }

    // Headers y Columnas
    let headers = [];
    for(let i=1; i<=numVars; i++) headers.push(`x${i}`);
    let colIndex = numVars;
    const rowInfo = [];
    activeConstraints.forEach((c, i) => {
        const info = { s: null, a: null, op: c.operator };
        if (c.operator === '<=') { headers.push(`s${i+1}`); info.s = colIndex++; } 
        else if (c.operator === '>=') { headers.push(`s${i+1}`); info.s = colIndex++; headers.push(`a${i+1}`); info.a = colIndex++; } 
        else if (c.operator === '=') { headers.push(`a${i+1}`); info.a = colIndex++; }
        rowInfo.push(info);
    });
    headers.push("RHS");

    // Tablero Inicial
    const totalCols = colIndex + 1;
    const tableau = [];
    activeConstraints.forEach((c, i) => {
        const row = Array(totalCols).fill(0);
        c.coefficients.forEach((val, idx) => row[idx] = parseFloat(val) || 0);
        const info = rowInfo[i];
        if (info.op === '<=') row[info.s] = 1;
        else if (info.op === '>=') { row[info.s] = -1; row[info.a] = 1; }
        else if (info.op === '=') row[info.a] = 1;
        row[totalCols - 1] = parseFloat(c.rhs) || 0;
        tableau.push(row);
    });

    // Fila Z
    let zRow = Array(totalCols).fill(0);
    objCoeffs.forEach((val, i) => zRow[i] = -val);
    rowInfo.forEach(info => { if (info.a !== null) zRow[info.a] = M; });
    rowInfo.forEach((info, rowIndex) => {
        if (info.a !== null) {
            for(let j=0; j<totalCols; j++) zRow[j] -= M * tableau[rowIndex][j];
        }
    });
    tableau.push(zRow);
    stepsLog.push(formatTableau(tableau, headers));

    // Iteraciones
    let iteration = 0;
    let status = "OPTIMAL";
    while (iteration < 100) {
        iteration++;
        const lastRow = tableau[tableau.length - 1];
        let minValue = -1e-9;
        let pivotCol = -1;
        for (let j = 0; j < totalCols - 1; j++) {
            if (lastRow[j] < minValue) { minValue = lastRow[j]; pivotCol = j; }
        }
        if (pivotCol === -1) { stepsLog.push(`\n✅ Óptimo en iteración ${iteration-1}.`); break; }
        
        let pivotRow = -1;
        let minRatio = Infinity;
        for (let i = 0; i < numConstraints; i++) {
            const val = tableau[i][pivotCol];
            const rhs = tableau[i][totalCols - 1];
            if (val > 1e-9) {
                const ratio = rhs / val;
                if (ratio < minRatio) { minRatio = ratio; pivotRow = i; }
            }
        }
        if (pivotRow === -1) { status = "UNBOUNDED"; break; }
        
        stepsLog.push(`\nIteración ${iteration}: Pivote [${pivotRow+1}, ${headers[pivotCol]}]`);
        const pivotVal = tableau[pivotRow][pivotCol];
        for (let j = 0; j < totalCols; j++) tableau[pivotRow][j] /= pivotVal;
        for (let i = 0; i < tableau.length; i++) {
            if (i !== pivotRow) {
                const factor = tableau[i][pivotCol];
                for (let j = 0; j < totalCols; j++) tableau[i][j] -= factor * tableau[pivotRow][j];
            }
        }
        stepsLog.push(formatTableau(tableau, headers));
    }

    if (status === "UNBOUNDED") {
        setSolution({ error: "Solución no acotada" });
        setSteps(stepsLog);
        return null; // Retornamos null para detener flujo
    }

    // Resultados
    const finalVars = Array(numVars).fill(0);
    for(let j=0; j<numVars; j++) {
        let isBasic = true;
        let rowOne = -1;
        for(let i=0; i<numConstraints; i++) {
            if (Math.abs(tableau[i][j] - 1) < 1e-5) { if (rowOne === -1) rowOne = i; else isBasic = false; }
            else if (Math.abs(tableau[i][j]) > 1e-5) isBasic = false;
        }
        if (isBasic && rowOne !== -1) finalVars[j] = tableau[rowOne][totalCols-1];
    }

    let zFinal = tableau[tableau.length - 1][totalCols - 1];
    if (isMinimization) zFinal = -zFinal;

    // Retornamos objeto en lugar de setear estado directo
    return { variables: finalVars, z: zFinal, stepsLog };
  };

  // --- GRÁFICO (VISUAL) ---
  const solveGraphical = () => {
    const stepsLog = [];
    stepsLog.push("=== MÉTODO GRÁFICO ===\n");

    if (variables !== 2) {
      setSolution({ error: "El método gráfico solo funciona con 2 variables" });
      return null;
    }

    const c1 = parseFloat(objective[0]) || 0;
    const c2 = parseFloat(objective[1]) || 0;
    let points = [[0, 0]];
    const datasets = [];

    constraints.forEach((c, idx) => {
      const a = parseFloat(c.coefficients[0]) || 0;
      const b = parseFloat(c.coefficients[1]) || 0;
      const rhs = parseFloat(c.rhs) || 0;

      stepsLog.push(`Analizando R${idx + 1}: ${a}x₁ + ${b}x₂ ${c.operator} ${rhs}`);

      if (a !== 0) points.push([rhs / a, 0]); 
      if (b !== 0) points.push([0, rhs / b]); 

      let linePoints = [];
      const allRhs = constraints.map(rest => parseFloat(rest.rhs) || 0);
      const maxRhs = Math.max(...allRhs, 10); 
      const scaleVal = maxRhs * 2; 

      if (b !== 0 && Math.abs(b) > 0.0001) {
        linePoints = [
          { x: 0, y: rhs / b },
          { x: scaleVal, y: (rhs - a * scaleVal) / b }
        ];
        if (( -a/b ) > 0) {
             linePoints.unshift({ x: -scaleVal/2, y: (rhs - a * (-scaleVal/2)) / b });
        }
      } else if (a !== 0 && Math.abs(a) > 0.0001) {
        linePoints = [
          { x: rhs / a, y: 0 },
          { x: rhs / a, y: scaleVal }
        ];
      }
      datasets.push({
        label: `R${idx + 1}`,
        data: linePoints,
        showLine: true,
        borderColor: `hsl(${idx * 70 + 180}, 70%, 45%)`,
        borderWidth: 2,
        pointRadius: 0,
        fill: false
      });
    });

    for (let i = 0; i < constraints.length; i++) {
      for (let j = i + 1; j < constraints.length; j++) {
        const A1 = parseFloat(constraints[i].coefficients[0]) || 0;
        const B1 = parseFloat(constraints[i].coefficients[1]) || 0;
        const C1 = parseFloat(constraints[i].rhs) || 0;
        const A2 = parseFloat(constraints[j].coefficients[0]) || 0;
        const B2 = parseFloat(constraints[j].coefficients[1]) || 0;
        const C2 = parseFloat(constraints[j].rhs) || 0;
        const det = A1 * B2 - A2 * B1;
        if (Math.abs(det) > 0.000001) {
          const x = (C1 * B2 - C2 * B1) / det;
          const y = (A1 * C2 - A2 * C1) / det;
          points.push([x, y]);
        }
      }
    }

    let feasiblePoints = points.filter(([x, y]) => {
      if (x < -0.001 || y < -0.001) return false;
      return constraints.every(c => {
        const a = parseFloat(c.coefficients[0]) || 0;
        const b = parseFloat(c.coefficients[1]) || 0;
        const rhs = parseFloat(c.rhs) || 0;
        const val = a * x + b * y;
        const tolerance = 0.001;
        if (c.operator === '<=') return val <= rhs + tolerance;
        if (c.operator === '>=') return val >= rhs - tolerance;
        return Math.abs(val - rhs) < tolerance; 
      });
    });
    
    const uniquePointsMap = new Map();
    feasiblePoints.forEach(([x, y]) => {
        const key = `${x.toFixed(4)},${y.toFixed(4)}`;
        if (!uniquePointsMap.has(key)) {
            uniquePointsMap.set(key, [x, y]);
        }
    });
    feasiblePoints = Array.from(uniquePointsMap.values());

    if (feasiblePoints.length === 0) {
      setSolution({ error: "No existe una región factible para este problema." });
      setGraphData(null); 
      return null;
    }

    stepsLog.push(`\nSe encontraron ${feasiblePoints.length} vértices factibles.`);
    let bestZ = optimization === 'maximizar' ? -Infinity : Infinity;
    let bestPoint = null;

    stepsLog.push("Evaluando vértices:");
    feasiblePoints.forEach(([x, y]) => {
      const z = c1 * x + c2 * y;
      stepsLog.push(`  -> Punto (${x.toFixed(2)}, ${y.toFixed(2)}): Z = ${z.toFixed(2)}`);
      if (optimization === 'maximizar') {
        if (z > bestZ) { bestZ = z; bestPoint = [x, y]; }
      } else {
        if (z < bestZ) { bestZ = z; bestPoint = [x, y]; }
      }
    });

    stepsLog.push(`\n✅ Solución Óptima: X₁=${bestPoint[0].toFixed(2)}, X₂=${bestPoint[1].toFixed(2)} con Z = ${bestZ.toFixed(2)}`);

    datasets.push({
      label: 'Vértices Factibles',
      data: feasiblePoints.map(p => ({ x: p[0], y: p[1] })),
      backgroundColor: '#16a34a', 
      pointRadius: 5,
      type: 'scatter' 
    });
    datasets.push({
      label: 'Punto Óptimo',
      data: [{ x: bestPoint[0], y: bestPoint[1] }],
      backgroundColor: '#dc2626', 
      borderColor: '#dc2626',
      pointRadius: 8,
      pointHoverRadius: 10,
      type: 'scatter'
    });

    // Retornamos objeto en lugar de setear estado directo
    return { variables: bestPoint, z: bestZ, stepsLog, graphData: { datasets } };
  };

  // --- SENSIBILIDAD ---
  const calculateSensitivity = (optimalResult) => {
      if (!optimalResult || !optimalResult.variables) return null;
      const sensitivityReport = [];
      const { z: optimalZ, variables: optimalVars } = optimalResult;
      
      constraints.forEach((c, i) => {
          let lhs = 0;
          c.coefficients.forEach((coef, j) => {
              lhs += (parseFloat(coef) || 0) * (optimalVars[j] || 0);
          });
          const rhs = parseFloat(c.rhs) || 0;
          
          let type = "";
          let slack = 0;
          let status = "";

          if (c.operator === '<=') {
              slack = rhs - lhs;
              type = "Holgura";
          } else if (c.operator === '>=') {
              slack = lhs - rhs;
              type = "Exceso";
          } else {
              slack = 0;
              type = "Artificial";
          }

          const isActive = Math.abs(slack) < 1e-4;
          status = isActive ? "Activa (Limitante)" : "Inactiva";

          // Precio Sombra: Perturbación
          let shadowPrice = 0;
          const delta = 1;
          const perturbedConstraints = JSON.parse(JSON.stringify(constraints));
          const currentRhs = parseFloat(perturbedConstraints[i].rhs) || 0;
          perturbedConstraints[i].rhs = (currentRhs + delta).toString();

          const perturbedResult = runSimplexLogic(variables, objective, perturbedConstraints, optimization);
          
          if (perturbedResult.status === "OPTIMAL") {
              const diff = perturbedResult.z - optimalZ;
              shadowPrice = diff / delta;
          }

          sensitivityReport.push({
              id: i + 1,
              lhs: lhs,
              rhs: rhs,
              slack: slack,
              type: type,
              status: status,
              shadowPrice: shadowPrice
          });
      });
      return sensitivityReport;
  };

  const solve = () => {
    setSolution(null);
    setSteps([]);
    setGraphData(null); 
    
    let result = null;
    if (method === 'simplex') result = solveSimplex();
    else if (method === 'grafico') result = solveGraphical();
    
    // Si tenemos resultado, procesamos todo
    if (result) {
        let sensData = null;
        if (showSensitivity) {
            sensData = calculateSensitivity(result);
        }

        setSolution({ 
            variables: result.variables, 
            z: result.z, 
            sensitivity: sensData // Añadimos sensibilidad al objeto
        });
        
        setSteps(result.stepsLog);
        
        if (result.graphData) {
            setGraphData(result.graphData);
        }
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4 font-sans">
      <div className="max-w-6xl mx-auto">
        {/* CABECERA CON LOGO */}
        <div className="mb-8 flex flex-col md:flex-row items-center justify-center gap-4 md:gap-6">
            <img 
                src="/Logo.png" 
                alt="Logo Universidad" 
                className="h-20 w-auto object-contain shadow-sm rounded-lg"
            />
            <div className="text-center md:text-left">
                <h1 className="text-4xl font-extrabold text-slate-800 mb-1">Programación Lineal</h1>
                <p className="text-slate-500 font-medium">Simplex BigM • Gráfico • Sensibilidad</p>
            </div>
        </div>

        <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
            {/* BARRA SUPERIOR CONFIG */}
            <div className="bg-slate-900 px-6 py-4 flex flex-wrap items-center gap-6 text-white">
                <div className="flex items-center gap-2">
                    <Settings className="text-blue-400" />
                    <span className="font-bold">Configuración</span>
                </div>
                
                {/* VARIABLES */}
                <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-400 uppercase">Vars:</span>
                    <input 
                        type="number" min="2" max="10" 
                        value={variables}
                        onChange={(e) => handleVariablesChange(parseInt(e.target.value))}
                        className="w-16 px-2 py-1 text-slate-900 rounded font-bold outline-none"
                    />
                </div>

                {/* METODO */}
                <div className="flex items-center gap-2">
                     <span className="text-xs font-bold text-slate-400 uppercase">Método:</span>
                     <select 
                        value={method} onChange={(e) => setMethod(e.target.value)}
                        className="px-2 py-1 text-slate-900 rounded font-bold outline-none"
                     >
                        <option value="simplex">Simplex (Big M)</option>
                        <option value="grafico" disabled={variables > 2}>Gráfico (2D)</option>
                     </select>
                </div>

                {/* OBJETIVO */}
                <div className="flex bg-slate-800 rounded p-1">
                    <button onClick={() => setOptimization('maximizar')} className={`px-3 py-1 rounded text-xs font-bold ${optimization==='maximizar' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>MAX</button>
                    <button onClick={() => setOptimization('minimizar')} className={`px-3 py-1 rounded text-xs font-bold ${optimization==='minimizar' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>MIN</button>
                </div>

                {/* CHECKBOXES VISUALIZACIÓN */}
                <div className="flex items-center gap-4 ml-auto">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input type="checkbox" checked={showStepByStep} onChange={(e) => setShowStepByStep(e.target.checked)} className="accent-blue-500 h-4 w-4" />
                        <span className="text-sm">Pasos</span>
                    </label>
                    <label className="flex items-center gap-2 cursor-pointer bg-slate-800 px-3 py-1 rounded border border-slate-700 hover:border-blue-500 transition select-none">
                        <input type="checkbox" checked={showSensitivity} onChange={(e) => setShowSensitivity(e.target.checked)} className="accent-green-500 h-4 w-4" />
                        <span className="text-sm font-bold text-green-400">Análisis Sensibilidad</span>
                    </label>
                </div>
            </div>

            {/* CUERPO PRINCIPAL */}
            <div className="p-6 grid lg:grid-cols-3 gap-8">
                {/* IZQUIERDA: INPUTS */}
                <div className="lg:col-span-1 space-y-6">
                    <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
                        <h3 className="font-bold text-slate-700 mb-3 text-sm uppercase">Función Objetivo (Z)</h3>
                        <div className="flex flex-wrap gap-2 items-center">
                            <span className="font-serif italic font-bold text-lg">Z =</span>
                            {objective.map((coef, i) => (
                                <div key={i} className="flex items-center">
                                    <input type="number" value={coef} onChange={(e) => updateObjective(i, e.target.value)} className="w-16 p-1 text-center border rounded font-bold text-slate-700" placeholder="0" />
                                    <span className="ml-1 text-slate-500">x<sub>{i+1}</sub></span>
                                    {i < objective.length - 1 && <span className="mx-1">+</span>}
                                </div>
                            ))}
                        </div>
                    </div>

                    <div>
                        <div className="flex justify-between items-center mb-2">
                            <h3 className="font-bold text-slate-700 text-sm uppercase">Restricciones</h3>
                            <button onClick={addConstraint} className="text-xs bg-blue-100 text-blue-700 px-2 py-1 rounded hover:bg-blue-200 font-bold flex gap-1"><Plus size={14}/> Add</button>
                        </div>
                        <div className="space-y-2">
                            {constraints.map((row, i) => (
                                <div key={i} className="flex items-center gap-1 bg-white p-2 rounded border hover:border-blue-400 transition">
                                    <span className="text-xs font-bold text-slate-300 w-4">R{i+1}</span>
                                    {row.coefficients.map((coef, j) => (
                                        <div key={j} className="flex items-center">
                                            <input type="number" value={coef} onChange={(e) => updateConstraint(i, 'coefficient', e.target.value, j)} className="w-14 p-1 text-center border rounded text-sm" placeholder="0"/>
                                            {j < row.coefficients.length-1 && <span className="text-slate-300 mx-1 text-xs">+</span>}
                                        </div>
                                    ))}
                                    <select value={row.operator} onChange={(e) => updateConstraint(i, 'operator', e.target.value)} className="bg-slate-100 rounded text-sm font-bold mx-1">
                                        <option value="<=">≤</option>
                                        <option value=">=">≥</option>
                                        <option value="=">=</option>
                                    </select>
                                    <input type="number" value={row.rhs} onChange={(e) => updateConstraint(i, 'rhs', e.target.value)} className="w-14 p-1 text-center border rounded font-bold text-sm" placeholder="RHS"/>
                                    <button onClick={() => removeConstraint(i)} className="ml-auto text-red-300 hover:text-red-500"><Trash2 size={14}/></button>
                                </div>
                            ))}
                        </div>
                        
                        <button onClick={solve} className="w-full mt-6 bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-lg shadow-lg active:scale-95 transition flex justify-center items-center gap-2">
                            <Calculator className="w-5 h-5" /> CALCULAR SOLUCIÓN
                        </button>
                    </div>
                </div>

                {/* DERECHA: RESULTADOS */}
                <div className="lg:col-span-2 space-y-6">
                    {solution && !solution.error && (
                        <div className="animate-in fade-in slide-in-from-bottom-4 space-y-6">
                            
                            {/* TARJETA RESULTADO PRINCIPAL */}
                            <div className="bg-white rounded-xl shadow border border-slate-200 p-6 flex flex-col md:flex-row items-center justify-around gap-6">
                                <div className="text-center">
                                    <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">Función Objetivo</p>
                                    <p className="text-5xl font-black text-blue-600">{solution.z.toFixed(4)}</p>
                                </div>
                                <div className="flex gap-4 flex-wrap justify-center">
                                    {solution.variables.map((val, i) => (
                                        <div key={i} className="bg-slate-50 border border-slate-100 p-3 rounded-lg min-w-[80px] text-center">
                                            <p className="text-xs font-bold text-slate-400">X<sub>{i+1}</sub></p>
                                            <p className="text-xl font-bold text-slate-700">{val.toFixed(4)}</p>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            {/* TABLA DE SENSIBILIDAD (SOLO SI SE SELECCIONA) */}
                            {showSensitivity && solution.sensitivity && (
                                <div className="bg-white rounded-xl shadow border border-green-200 overflow-hidden">
                                    <div className="bg-green-50 px-6 py-3 border-b border-green-100 flex items-center gap-2">
                                        <TrendingUp className="text-green-600 w-5 h-5" />
                                        <h3 className="font-bold text-green-800">Reporte de Análisis de Sensibilidad</h3>
                                    </div>
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-sm text-left">
                                            <thead className="bg-green-50 text-green-800 uppercase text-xs font-bold">
                                                <tr>
                                                    <th className="px-6 py-3">Restricción</th>
                                                    <th className="px-6 py-3">Estado</th>
                                                    <th className="px-6 py-3">Holgura / Exceso</th>
                                                    <th className="px-6 py-3 text-right">Precio Sombra (Dual)</th>
                                                </tr>
                                            </thead>
                                            <tbody className="divide-y divide-green-50">
                                                {solution.sensitivity.map((item, idx) => (
                                                    <tr key={idx} className="hover:bg-green-50/50">
                                                        <td className="px-6 py-3 font-medium text-slate-700">R{item.id}</td>
                                                        <td className="px-6 py-3">
                                                            <span className={`px-2 py-1 rounded text-xs font-bold ${item.status.includes('Activa') ? 'bg-green-100 text-green-700' : 'bg-slate-100 text-slate-500'}`}>
                                                                {item.status}
                                                            </span>
                                                        </td>
                                                        <td className="px-6 py-3 font-mono text-slate-600">{item.slack.toFixed(4)}</td>
                                                        <td className="px-6 py-3 text-right font-mono font-bold text-blue-600">
                                                            {item.shadowPrice.toFixed(4)}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                    <p className="px-6 py-2 text-xs text-slate-400 italic bg-slate-50 border-t">
                                        * Precio Sombra: Cambio en Z por unidad adicional en el RHS de la restricción.
                                    </p>
                                </div>
                            )}

                            {/* GRÁFICA */}
                            {method === 'grafico' && graphData && (
                                <div className="mt-8 w-full border rounded-xl p-6 bg-white shadow-lg">
                                    <h4 className="text-slate-700 font-bold mb-4 text-center text-xl">Gráfica de Región Factible</h4>
                                    <div className="h-[600px] w-full relative">
                                        <Scatter 
                                            data={graphData} 
                                            options={{
                                                responsive: true,
                                                maintainAspectRatio: false,
                                                layout: { padding: 20 },
                                                scales: {
                                                    x: { 
                                                        beginAtZero: true, 
                                                        title: { display: true, text: 'Variable X₁', font: { size: 14, weight: 'bold' } },
                                                        grid: { color: '#e2e8f0' }
                                                    },
                                                    y: { 
                                                        beginAtZero: true, 
                                                        title: { display: true, text: 'Variable X₂', font: { size: 14, weight: 'bold' } },
                                                        grid: { color: '#e2e8f0' }
                                                    }
                                                },
                                                plugins: {
                                                    legend: { position: 'bottom', labels: { font: { size: 12 }, padding: 20, usePointStyle: true } },
                                                    tooltip: { backgroundColor: 'rgba(15, 23, 42, 0.9)', padding: 12 }
                                                }
                                            }} 
                                        />
                                    </div>
                                </div>
                            )}

                            {/* PASOS */}
                            {showStepByStep && steps.length > 0 && (
                                <div className="bg-slate-900 rounded-xl p-6 shadow-inner overflow-hidden">
                                    <div className="flex items-center gap-2 text-yellow-500 mb-4">
                                        <List size={20} />
                                        <h3 className="font-bold uppercase tracking-widest text-sm">Registro de Procedimiento</h3>
                                    </div>
                                    <div className="font-mono text-xs text-green-400 whitespace-pre-wrap overflow-x-auto max-h-96">
                                        {steps.join('\n')}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                    
                    {solution && solution.error && (
                        <div className="bg-red-50 text-red-600 p-6 rounded-xl font-bold text-center border border-red-200">
                            {solution.error}
                        </div>
                    )}
                </div>
            </div>
        </div>
      </div>
    </div>
  );
}