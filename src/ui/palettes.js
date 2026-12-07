export const palettes = {
    pastel: [
        '#f6a0a6', '#97d8c4', '#a8bbf4', '#f9d879', '#d1a5e8',
        '#a9ce79', '#e687bb', '#92dce9', '#ffc49e', '#9291c6',
        '#6cae90', '#f4ecd8', '#b57e97', '#6598ba', '#e77b72',
        '#c39871', '#ac99e0', '#75caa0', '#b5aa86', '#abbec8',
    ],
    gems: [
        '#ca283f', '#159c71', '#2958bd', '#e7aa21', '#984db9',
        '#8dac2e', '#de448f', '#41bad0', '#ec6f32', '#504383',
        '#235d50', '#f2e6c6', '#713b58', '#29778f', '#893338',
        '#a56843', '#7278cc', '#83d7a4', '#ab935d', '#a0b1bc',
    ],
    neon: [
        '#ff3854', '#17ffad', '#497dff', '#ffec42', '#b75dff',
        '#b3ff39', '#ff51bc', '#36ecff', '#ff8b38', '#6662d5',
        '#119e68', '#fff4dc', '#c441f3', '#128cb9', '#ff6668',
        '#e0aa63', '#8969ff', '#8affcb', '#b7bd51', '#bdcee4',
    ],
    watercolor: [
        '#dc6c77', '#6bac9a', '#627ec2', '#deb652', '#ae78bf',
        '#99af63', '#c968a0', '#72c3d1', '#df956b', '#676597',
        '#4e8875', '#e5d7b6', '#926080', '#4b8da9', '#a94e55',
        '#ac805e', '#a995cd', '#9bc4a0', '#b5aa71', '#a5b1b8',
    ],
    petals: [
        '#ed4b56', '#20b78f', '#4971d9', '#eab720', '#ac51cb',
        '#8dce2e', '#e43c97', '#35bad5', '#f17b39', '#5a48b6',
        '#267d5b', '#fff1cb', '#9f477f', '#317997', '#af4045',
        '#b3784c', '#9b7de4', '#85d8a5', '#ad9839', '#9cb2be',
    ],
};

export function customUsable(v, count) {
    return v.colors.length >= count && (v.markers || v.contrast || new Set(v.colors).size === v.colors.length);
}
export function colorFor(id, visual, count) {
    return visual.custom && customUsable(visual, count) ? visual.colors[id] : palettes[visual.style][id];
}
