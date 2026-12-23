/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

import React from 'react';

const star = (x, y, k) => <path key={`s${x}-${y}`} transform={`translate(${x} ${y}) scale(${k})`} d="M0-10 2.5-2.5 10 0 2.5 2.5 0 10-2.5 2.5-10 0-2.5-2.5z" fill="#ffe3a3"/>;
const cloud = (x, y, k, fill) => <path transform={`translate(${x} ${y}) scale(${k})`} d="M0 60a34 34 0 0 1 30-52 48 48 0 0 1 88-4 40 40 0 0 1 62 24 24 24 0 0 1 4 32z" fill={fill}/>;
const tree = (x, y, k) => <path key={`t${x}`} transform={`translate(${x} ${y}) scale(${k})`} d="M0 0-20 50H20zM0-26-15 14H15z" fill="#0d4348"/>;

/** A night cut out of paper, behind everything */
export default React.memo(() => (
    <svg className="backdrop" viewBox="0 0 1360 840" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <rect width="1360" height="840" fill="#2b2a6b"/>
        {[[820, '#332f78'], [560, '#40398a'], [340, '#54469c'], [170, '#7657ae'], [80, '#ffd98a']].map(([r, fill]) => <circle key={r} cx="585" cy="96" r={r} fill={fill}/>)}
        <g fill="#f7c568"><circle cx="556" cy="62" r="13"/><circle cx="612" cy="44" r="8"/><circle cx="610" cy="78" r="15"/></g>
        {[[300, 12, .7], [462, 70, .9], [700, 28, 1.1], [480, 14, .6], [840, 12, .7], [1180, 10, .8], [1349, 96, .9], [11, 150, 1], [11, 300, .7], [1349, 300, .8], [120, 10, .6]].map(args => star(...args))}
        {cloud(560, 300, 1.5, '#f3a6b8')}{cloud(-50, 190, 1.7, '#8a6cc0')}{cloud(1180, 410, 1.5, '#f3a6b8')}
        <path d="M0 520C160 420 300 440 450 510S760 600 930 500s300-90 430-20v360H0z" fill="#e8798f"/>
        <path d="M0 620c190-90 330-20 520 10s330-110 520-70 210 60 320 30v250H0z" fill="#f59a63"/>
        <path d="M0 720c150-60 330-70 500-10s360 50 520-10 240-40 340-20v160H0z" fill="#1f8a86"/>
        <path d="M0 800c200-50 380-30 560 0s500 10 800-30v70H0z" fill="#12595f"/>
        {[[40, 745, 1], [95, 735, 1.4], [500, 745, 1.2], [1290, 730, 1.5], [1235, 745, 1]].map(args => tree(...args))}
    </svg>
));
