export const spiderCenter = 92;

export const spiderBars = [
    { bank: 'l', motor: 'motor.l', position: 'pan', colors: ['red', 'green', 'blue', 'white'] },
    { bank: 'r', motor: 'motor.r', position: 'tilt', colors: ['white', 'blue', 'green', 'red'] }
];

export const spiderColors = {
    red: [255, 44, 62],
    green: [51, 242, 106],
    blue: [41, 172, 255],
    white: [255, 249, 237]
};

export function isSpider(fixture) {
    return fixture.model?.trim().toLowerCase() === 'spider';
}

export function sampleSpiderPreview(level = 0, rgb = [255, 255, 255]) {
    const [red, green, blue] = rgb;
    const components = { red, green, blue, white: Math.min(red, green, blue) };
    return spiderBars.map(({ colors }) => ({
        motor: spiderCenter,
        levels: colors.map(color => level * components[color] / 255)
    }));
}
