import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import uPlot from '../../vendor/uplot/uPlot';
import '../../vendor/uplot/uPlot.css';
import { clock, formatCount, metrics, series, valueOf } from './metrics';
import type { Metric, Minute } from './metrics';

export function LiveActivity({ minutes }: { minutes: Minute[] }) {
    const host = useRef<HTMLDivElement>(null);
    const chart = useRef<uPlot | null>(null);
    const [hidden, setHidden] = useState<Metric[]>([]);
    const [cursor, setCursor] = useState<number | null>(null);

    useEffect(() => {
        const node = host.current;
        if (!node) return;
        const plot = new uPlot({
            width: Math.max(220, node.clientWidth), height: 224,
            legend: { show: false }, select: { show: false, left:0, top:0, width:0, height:0 },
            cursor: { drag: { x: false, y: false }, y: false, points: { size: 7 } },
            scales: { x: { time: false }, y: { range: (_u, _min, max) => [0, Math.max(1, Math.ceil(max || 0))] } },
            axes: [
                { stroke: '#64748b', grid: {stroke:'#e8edf4'}, ticks:{show:false}, size:32, space:72,
                  splits: (_u,_i,min,max) => {
                      if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
                      const step = max-min > 20*60 ? 600 : 300;
                      const ticks: number[] = [];
                      for (let t = Math.ceil(min/step)*step; t<=max; t+=step) ticks.push(t);
                      return ticks;
                  }, values: (_u, ticks) => ticks.map(clock) },
                { stroke:'#64748b', size:32, space:34, grid:{stroke:'#e0e6ee'}, ticks:{show:false},
                  splits: (_u,_i,min,max) => {
                      if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
                      const step = Math.max(1,Math.ceil((max-min)/4));
                      const ticks: number[]=[];
                      for (let n=0; n<=max; n+=step) ticks.push(n);
                      return ticks;
                  } },
            ],
            series: [{}, ...series.map(key => ({label:metrics[key].label, stroke:metrics[key].color,
                width:key==='total'?2.4:1.6, points:{show:true,size:3.5,width:0,fill:metrics[key].color}}))],
            hooks: { setCursor: [u => setCursor(u.cursor.left != null && u.cursor.left >= 0 ? u.cursor.idx ?? null : null)] },
        }, undefined, node);
        chart.current = plot;
        const resize = new ResizeObserver(() => {
            if (node.clientWidth > 0) plot.setSize({width:node.clientWidth, height:224});
        });
        resize.observe(node);
        return () => { resize.disconnect(); chart.current = null; plot.destroy(); };
    }, []);
    useEffect(() => {
        const chartData: uPlot.AlignedData = [minutes.map(m=>m.time), ...series.map(key=>minutes.map(m=>valueOf(m.counts,key)))];
        chart.current?.setData(chartData);
    }, [minutes]);
    useEffect(() => {
        series.forEach((key,i) => chart.current?.setSeries(i+1,{show:!hidden.includes(key)}));
    }, [hidden]);
    function toggle(key: Metric) {
        setHidden(previous => previous.includes(key) ? previous.filter(k=>k!==key) :
            previous.length < series.length-1 ? [...previous,key] : previous);
    }
    const selected = cursor === null ? null : minutes[cursor];
    const totals = series.map(key=>minutes.reduce((sum,m)=>sum+valueOf(m.counts,key),0));
    return <>
        <div className="pf-metric-tiles" aria-label="Метрики за последний час">
            {series.map((key,i)=><button type="button" key={key} aria-pressed={!hidden.includes(key)} onClick={()=>toggle(key)}
                style={{backgroundColor:metrics[key].color}}><span>{metrics[key].label}</span><strong>{formatCount(totals[i])}</strong></button>)}
        </div>
        <div className="pf-market-caption"><span>Операции / мин</span><span>Последний час · UTC</span></div>
        <div className="pf-market-frame">
            <div className="pf-market-canvas" ref={host} role="img" aria-label={'График операций по минутам за последний час. Всего '+totals[0]} />
            {selected && <div className="pf-market-tip"><strong>{clock(selected.time)} UTC</strong>{series.filter(key=>!hidden.includes(key)).map(key=>
                <span key={key}><i style={{background:metrics[key].color}}/>{metrics[key].label}<b>{valueOf(selected.counts,key)}</b></span>)}</div>}
        </div>
        <div className="pf-market-key" aria-label="Линии графика">{series.map(key=><button type="button" key={key} aria-pressed={!hidden.includes(key)}
            onClick={()=>toggle(key)}><i style={{background:metrics[key].color}}>{!hidden.includes(key) && <Check size={10}/>}</i>{metrics[key].label}</button>)}</div>
    </>;
}
