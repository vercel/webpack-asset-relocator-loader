const fs = require('fs');
const path = require('path');
const read = file => fs.readFileSync(file, 'utf8');
const key = process.argv[2];
let cover = path.join(__dirname, 'covers', key + '.txt');
if (!fs.existsSync(cover)) {
  cover = path.join(__dirname, 'fallback.txt');
}
console.log(read(cover));

let other = path.join(__dirname, 'covers/book.txt');
if (key === 'book') {
  console.log(read(other));
} else {
  other = path.join(__dirname, 'fallback.txt');
}
console.log(read(other));

let filename;
filename = 'covers/book.txt';
function shadow(filename) {
  if (key !== 'book') filename = path.join(__dirname, 'fallback.txt');
  return read(filename);
}
console.log(shadow(cover), read(path.join(__dirname, filename)));

if (key === 'book') {
  filename = 'fallback.txt';
  console.log(read(path.join(__dirname, filename)));
}

let sibling = 'data/sibling.txt';
if (key === 'book') {
  sibling = 'unused.txt';
} else {
  console.log(read(path.join(__dirname, sibling)));
}

let equal;
if (key === 'book') equal = 'data/equal.txt';
else equal = 'data/equal.txt';
console.log(read(path.join(__dirname, equal)));

let nested = path.join(__dirname, 'covers/book.txt');
if (key !== 'book') {
  if (key === 'missing') nested = path.join(__dirname, 'fallback.txt');
} else {
  console.log(read(nested));
}
console.log(read(nested));
